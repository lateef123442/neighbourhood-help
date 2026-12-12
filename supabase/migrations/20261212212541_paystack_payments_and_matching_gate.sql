-- Migration 0020: server-priced Paystack checkout and unpaid-request matching gate.
BEGIN;

ALTER TABLE public.service_requests
  ADD COLUMN IF NOT EXISTS payment_state text NOT NULL DEFAULT 'not_required';
ALTER TABLE public.service_requests ALTER COLUMN payment_state SET DEFAULT 'unpaid';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.service_requests'::regclass AND conname='service_requests_payment_state_check') THEN
    ALTER TABLE public.service_requests ADD CONSTRAINT service_requests_payment_state_check
      CHECK (payment_state IN ('not_required','unpaid','paid','waived','refund_pending','refunded'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.service_pricing (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id text NOT NULL REFERENCES public.services(id) ON DELETE RESTRICT,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency character(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS service_pricing_one_active_per_service_idx
  ON public.service_pricing(service_id) WHERE active = true;
CREATE INDEX IF NOT EXISTS service_pricing_service_history_idx
  ON public.service_pricing(service_id, created_at DESC);
ALTER TABLE public.service_pricing ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.service_pricing FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.service_pricing TO service_role;

ALTER TABLE public.payment_intents ADD COLUMN IF NOT EXISTS checkout_url text;
ALTER TABLE public.payment_intents ADD COLUMN IF NOT EXISTS paid_at timestamp with time zone;

-- These ledgers are backend-owned. RLS remains enabled; clients must use the
-- authenticated Edge Function and never read or mutate payment rows directly.
REVOKE ALL ON TABLE public.payment_intents, public.payment_events, public.refunds, public.helper_payouts
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.payment_intents, public.payment_events, public.refunds, public.helper_payouts
  TO service_role;

CREATE OR REPLACE FUNCTION public.match_service_request_to_helpers(p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_request public.service_requests%ROWTYPE;
  v_candidate record;
  v_created integer := 0;
  v_rows integer := 0;
BEGIN
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST_ID'; END IF;
  SELECT * INTO v_request FROM public.service_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_NOT_FOUND'; END IF;
  IF v_request.status <> 'matching'::public.request_status THEN
    RETURN pg_catalog.jsonb_build_object('matched', 0, 'status', v_request.status::text);
  END IF;

  -- Legacy requests remain not_required. New requests default to unpaid and cannot
  -- be offered to helpers until a verified Paystack capture has been recorded.
  IF v_request.payment_state = 'unpaid' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.service_pricing sp
       WHERE sp.service_id = v_request.service_id AND sp.active = true
    ) THEN
      UPDATE public.service_requests SET matching_checked_at = pg_catalog.now() WHERE id = p_request_id;
      RETURN pg_catalog.jsonb_build_object('matched', 0, 'status', 'matching', 'reason', 'price_not_configured');
    END IF;
    UPDATE public.service_requests SET matching_checked_at = pg_catalog.now() WHERE id = p_request_id;
    RETURN pg_catalog.jsonb_build_object('matched', 0, 'status', 'matching', 'reason', 'payment_required');
  ELSIF v_request.payment_state NOT IN ('not_required','paid','waived') THEN
    UPDATE public.service_requests SET matching_checked_at = pg_catalog.now() WHERE id = p_request_id;
    RETURN pg_catalog.jsonb_build_object('matched', 0, 'status', 'matching', 'reason', 'payment_not_cleared');
  END IF;

  FOR v_candidate IN
    SELECT hp.user_id
      FROM public.helper_profiles AS hp
      JOIN public.users AS u ON u.id = hp.user_id
      JOIN public.user_roles AS ur ON ur.user_id = hp.user_id AND ur.role = 'helper'::public.app_role
      JOIN public.helper_services AS hs ON hs.helper_id = hp.user_id
       AND hs.service_id = v_request.service_id AND hs.approval_state = 'approved'
      JOIN public.helper_areas AS ha ON ha.helper_id = hp.user_id
       AND ha.area_id = v_request.area_id AND ha.approval_state = 'approved'
     WHERE u.status = 'active'::public.account_status
       AND u.deleted_at IS NULL
       AND u.email_verified_at IS NOT NULL
       AND hp.approval_state = 'approved'::public.helper_approval_state
       AND hp.photo_check_state = 'verified'::public.photo_check_state
       AND hp.verified_phone = true
       AND hp.availability_state = 'online'
       AND (
         SELECT pg_catalog.count(*)::integer
           FROM public.assignments AS a
          WHERE a.helper_id = hp.user_id
            AND a.status NOT IN ('completed'::public.assignment_status, 'cancelled'::public.assignment_status)
       ) < hp.capacity_limit
       AND NOT EXISTS (
         SELECT 1 FROM public.request_offers AS old_offer
          WHERE old_offer.request_id = p_request_id AND old_offer.helper_id = hp.user_id
       )
     ORDER BY hp.rating_average DESC, hp.rating_count DESC, hp.completed_jobs DESC, hp.created_at ASC
     LIMIT 5
     FOR UPDATE OF hp SKIP LOCKED
  LOOP
    INSERT INTO public.request_offers(request_id, helper_id, status, offered_at, expires_at)
    VALUES (p_request_id, v_candidate.user_id, 'offered'::public.offer_status, pg_catalog.now(), pg_catalog.now() + interval '15 minutes')
    ON CONFLICT (request_id, helper_id) DO NOTHING;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_created := v_created + v_rows;
  END LOOP;

  UPDATE public.service_requests SET matching_checked_at = pg_catalog.now() WHERE id = p_request_id;

  IF v_created > 0 THEN
    INSERT INTO public.outbox_events(event_type, aggregate_type, aggregate_id, payload)
    VALUES (
      'request.offers_created',
      'service_request',
      p_request_id,
      pg_catalog.jsonb_build_object('requestId', p_request_id, 'offerCount', v_created)
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object('matched', v_created, 'status', 'matching');
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_paystack_payment_intent(p_customer_id uuid, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_request public.service_requests%ROWTYPE;
  v_user public.users%ROWTYPE;
  v_price public.service_pricing%ROWTYPE;
  v_intent public.payment_intents%ROWTYPE;
BEGIN
  IF p_customer_id IS NULL OR p_request_id IS NULL THEN RAISE EXCEPTION 'INVALID_PAYMENT_INPUT'; END IF;

  SELECT * INTO v_request FROM public.service_requests
   WHERE id=p_request_id AND customer_id=p_customer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_REQUEST_NOT_FOUND'; END IF;
  IF v_request.status <> 'matching'::public.request_status THEN RAISE EXCEPTION 'REQUEST_NOT_PAYABLE'; END IF;
  IF v_request.payment_state='paid' THEN RAISE EXCEPTION 'REQUEST_ALREADY_PAID'; END IF;
  IF v_request.payment_state <> 'unpaid' THEN RAISE EXCEPTION 'REQUEST_NOT_PAYABLE'; END IF;

  SELECT * INTO v_user FROM public.users
   WHERE id=p_customer_id AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND OR v_user.status <> 'active'::public.account_status OR v_user.email_verified_at IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=p_customer_id AND role='customer'::public.app_role)
  THEN RAISE EXCEPTION 'VERIFIED_CUSTOMER_REQUIRED'; END IF;

  SELECT * INTO v_price FROM public.service_pricing
   WHERE service_id=v_request.service_id AND active=true FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SERVICE_PRICE_NOT_CONFIGURED'; END IF;

  IF EXISTS (SELECT 1 FROM public.payment_intents pi WHERE pi.request_id=p_request_id AND pi.provider='paystack' AND pi.status='captured'::public.payment_status) THEN
    RAISE EXCEPTION 'REQUEST_ALREADY_PAID';
  END IF;

  SELECT * INTO v_intent FROM public.payment_intents pi
   WHERE pi.request_id=p_request_id AND pi.customer_id=p_customer_id AND pi.provider='paystack'
     AND pi.status IN ('created'::public.payment_status,'requires_action'::public.payment_status)
   ORDER BY pi.created_at DESC LIMIT 1 FOR UPDATE;

  IF FOUND AND (v_intent.amount_minor <> v_price.amount_minor OR v_intent.currency <> v_price.currency) THEN
    UPDATE public.payment_intents SET status='cancelled'::public.payment_status,updated_at=pg_catalog.now()
     WHERE id=v_intent.id;
    v_intent := NULL;
  END IF;

  IF v_intent.id IS NULL THEN
    INSERT INTO public.payment_intents(request_id,customer_id,provider,provider_reference,amount_minor,currency,status)
    VALUES(p_request_id,p_customer_id,'paystack',NULL,v_price.amount_minor,v_price.currency,'created'::public.payment_status)
    RETURNING * INTO v_intent;
    UPDATE public.payment_intents SET provider_reference='nh_' || v_intent.id::text
     WHERE id=v_intent.id RETURNING * INTO v_intent;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'intent_id',v_intent.id,'request_id',v_request.id,'amount_minor',v_intent.amount_minor,
    'currency',pg_catalog.btrim(v_intent.currency::text),'provider_reference',v_intent.provider_reference,
    'checkout_url',v_intent.checkout_url,'customer_email',v_user.email
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_paystack_payment_success(
  p_payment_intent_id uuid,
  p_provider_reference text,
  p_provider_event_id text,
  p_amount_minor bigint,
  p_currency text,
  p_payload_digest text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_intent public.payment_intents%ROWTYPE;
  v_event public.payment_events%ROWTYPE;
  v_request public.service_requests%ROWTYPE;
  v_inserted integer := 0;
  v_match jsonb;
  v_result text := 'captured';
BEGIN
  IF p_payment_intent_id IS NULL OR p_provider_reference IS NULL OR pg_catalog.length(p_provider_reference) NOT BETWEEN 1 AND 160
     OR p_provider_event_id IS NULL OR pg_catalog.length(p_provider_event_id) NOT BETWEEN 1 AND 200
     OR p_amount_minor IS NULL OR p_amount_minor <= 0
     OR p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$'
     OR p_payload_digest IS NULL OR p_payload_digest !~ '^[0-9a-f]{64}$'
  THEN RAISE EXCEPTION 'INVALID_VERIFIED_PAYMENT'; END IF;

  SELECT * INTO v_intent FROM public.payment_intents WHERE id=p_payment_intent_id FOR UPDATE;
  IF NOT FOUND OR v_intent.provider <> 'paystack' OR v_intent.provider_reference <> p_provider_reference THEN
    RAISE EXCEPTION 'PAYMENT_INTENT_NOT_FOUND';
  END IF;
  IF v_intent.amount_minor <> p_amount_minor OR pg_catalog.btrim(v_intent.currency::text) <> p_currency THEN
    RAISE EXCEPTION 'PAYMENT_AMOUNT_OR_CURRENCY_MISMATCH';
  END IF;

  SELECT * INTO v_event FROM public.payment_events WHERE provider_event_id=p_provider_event_id;
  IF FOUND THEN
    IF v_event.payment_intent_id <> v_intent.id OR v_event.event_type <> 'charge.success' THEN
      RAISE EXCEPTION 'PAYMENT_EVENT_REPLAY_MISMATCH';
    END IF;
  ELSE
    INSERT INTO public.payment_events(payment_intent_id,provider_event_id,event_type,payload_digest,verified_at)
    VALUES(v_intent.id,p_provider_event_id,'charge.success',p_payload_digest,pg_catalog.now())
    ON CONFLICT (provider_event_id) DO NOTHING;
    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    IF v_inserted=0 THEN
      SELECT * INTO v_event FROM public.payment_events WHERE provider_event_id=p_provider_event_id;
      IF NOT FOUND OR v_event.payment_intent_id <> v_intent.id OR v_event.event_type <> 'charge.success' THEN
        RAISE EXCEPTION 'PAYMENT_EVENT_REPLAY_MISMATCH';
      END IF;
    END IF;
  END IF;

  IF v_intent.status='captured'::public.payment_status THEN
    SELECT * INTO v_request FROM public.service_requests WHERE id=v_intent.request_id;
    RETURN pg_catalog.jsonb_build_object(
      'status',CASE WHEN v_request.payment_state='refund_pending' THEN 'refund_pending' ELSE 'captured' END,
      'request_id',v_intent.request_id,'already_processed',true
    );
  END IF;

  UPDATE public.payment_intents SET status='captured'::public.payment_status,
    paid_at=COALESCE(paid_at,pg_catalog.now()),updated_at=pg_catalog.now()
   WHERE id=v_intent.id;

  SELECT * INTO v_request FROM public.service_requests WHERE id=v_intent.request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_REQUEST_NOT_FOUND'; END IF;
  IF v_request.status='matching'::public.request_status THEN
    UPDATE public.service_requests SET payment_state='paid',updated_at=pg_catalog.now()
     WHERE id=v_request.id;
    v_match := public.match_service_request_to_helpers(v_request.id);
  ELSE
    -- Payment may complete after the customer cancelled or the request changed.
    -- Record the charge and queue a full refund for operator review, but never match it.
    INSERT INTO public.refunds(payment_intent_id,amount_minor,reason_code,status)
    SELECT v_intent.id,v_intent.amount_minor,'request_not_matchable_after_payment','pending'
     WHERE NOT EXISTS (SELECT 1 FROM public.refunds r WHERE r.payment_intent_id=v_intent.id AND r.status IN ('pending','processing','succeeded'));
    UPDATE public.service_requests SET payment_state='refund_pending',updated_at=pg_catalog.now()
     WHERE id=v_request.id AND payment_state <> 'refunded';
    v_result := 'refund_pending';
    v_match := pg_catalog.jsonb_build_object('matched',0,'status',v_request.status::text,'reason','request_not_matchable');
  END IF;

  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code)
  VALUES(v_intent.customer_id,'payment.paystack_captured','payment_intent',v_intent.id,
    CASE WHEN v_result='captured' THEN 'provider_verified_amount_currency_and_signature_or_verify' ELSE 'payment_after_request_became_unmatchable_refund_pending' END);
  INSERT INTO public.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  VALUES('payment.captured','payment_intent',v_intent.id,
    pg_catalog.jsonb_build_object('paymentIntentId',v_intent.id,'requestId',v_intent.request_id,'customerId',v_intent.customer_id,'status',v_result));
  RETURN pg_catalog.jsonb_build_object('status',v_result,'request_id',v_intent.request_id,'matching',v_match);
END;
$function$;

REVOKE ALL ON FUNCTION public.create_paystack_payment_intent(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_paystack_payment_success(uuid,text,text,bigint,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_paystack_payment_intent(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_paystack_payment_success(uuid,text,text,bigint,text,text) TO service_role;

COMMIT;
