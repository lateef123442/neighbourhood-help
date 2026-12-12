-- Migration 0023: serialize Paystack checkout creation and lock the customer quote.
BEGIN;

ALTER TABLE public.payment_intents
  ADD COLUMN IF NOT EXISTS service_pricing_id uuid REFERENCES public.service_pricing(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS checkout_initializing_at timestamptz;

-- There can be only one live Paystack checkout for a service request.
-- Historical failed/cancelled transactions remain available for audit.
CREATE UNIQUE INDEX IF NOT EXISTS payment_intents_one_active_paystack_per_request_idx
  ON public.payment_intents(request_id)
  WHERE provider='paystack' AND status IN ('created'::public.payment_status,'requires_action'::public.payment_status);

CREATE OR REPLACE FUNCTION public.create_paystack_payment_intent(
  p_customer_id uuid,
  p_request_id uuid,
  p_service_pricing_id uuid
)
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
  v_recovery boolean := false;
BEGIN
  IF p_customer_id IS NULL OR p_request_id IS NULL OR p_service_pricing_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_INPUT';
  END IF;

  -- Serializes all attempts for this request, including rapid duplicate taps.
  SELECT * INTO v_request
    FROM public.service_requests
   WHERE id=p_request_id AND customer_id=p_customer_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_REQUEST_NOT_FOUND'; END IF;
  IF v_request.payment_state='paid' THEN RAISE EXCEPTION 'REQUEST_ALREADY_PAID'; END IF;
  IF v_request.payment_state <> 'unpaid' OR v_request.status <> 'matching'::public.request_status THEN
    RAISE EXCEPTION 'REQUEST_NOT_PAYABLE';
  END IF;

  SELECT * INTO v_user FROM public.users
   WHERE id=p_customer_id AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND OR v_user.status <> 'active'::public.account_status OR v_user.email_verified_at IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=p_customer_id AND role='customer'::public.app_role)
  THEN RAISE EXCEPTION 'VERIFIED_CUSTOMER_REQUIRED'; END IF;

  -- An already-created/captured intent is always reused. Its saved amount is the
  -- agreed quote even if an operator later changes the catalogue price.
  SELECT * INTO v_intent FROM public.payment_intents pi
   WHERE pi.request_id=p_request_id AND pi.customer_id=p_customer_id AND pi.provider='paystack'
     AND pi.status IN ('captured'::public.payment_status,'created'::public.payment_status,'requires_action'::public.payment_status)
   ORDER BY CASE WHEN pi.status='captured'::public.payment_status THEN 0 ELSE 1 END,pi.created_at DESC
   LIMIT 1 FOR UPDATE;

  IF FOUND AND v_intent.status='captured'::public.payment_status THEN
    RETURN pg_catalog.jsonb_build_object(
      'intent_id',v_intent.id,'request_id',v_request.id,'amount_minor',v_intent.amount_minor,
      'currency',pg_catalog.btrim(v_intent.currency::text),'provider_reference',v_intent.provider_reference,
      'checkout_url',v_intent.checkout_url,'customer_email',v_user.email,'payment_status','captured',
      'initialize_required',false,'recovery_required',false
    );
  END IF;

  IF FOUND THEN
    IF v_intent.checkout_url IS NOT NULL THEN
      RETURN pg_catalog.jsonb_build_object(
        'intent_id',v_intent.id,'request_id',v_request.id,'amount_minor',v_intent.amount_minor,
        'currency',pg_catalog.btrim(v_intent.currency::text),'provider_reference',v_intent.provider_reference,
        'checkout_url',v_intent.checkout_url,'customer_email',v_user.email,'payment_status',v_intent.status::text,
        'initialize_required',false,'recovery_required',false
      );
    END IF;

    IF v_intent.checkout_initializing_at IS NULL
       OR v_intent.checkout_initializing_at < pg_catalog.now()-interval '45 seconds' THEN
      v_recovery := v_intent.checkout_initializing_at IS NOT NULL;
      UPDATE public.payment_intents SET checkout_initializing_at=pg_catalog.now(),updated_at=pg_catalog.now()
       WHERE id=v_intent.id RETURNING * INTO v_intent;
      RETURN pg_catalog.jsonb_build_object(
        'intent_id',v_intent.id,'request_id',v_request.id,'amount_minor',v_intent.amount_minor,
        'currency',pg_catalog.btrim(v_intent.currency::text),'provider_reference',v_intent.provider_reference,
        'checkout_url',NULL,'customer_email',v_user.email,'payment_status',v_intent.status::text,
        'initialize_required',true,'recovery_required',v_recovery,'initializing_at',v_intent.checkout_initializing_at
      );
    END IF;

    RETURN pg_catalog.jsonb_build_object(
      'intent_id',v_intent.id,'request_id',v_request.id,'amount_minor',v_intent.amount_minor,
      'currency',pg_catalog.btrim(v_intent.currency::text),'provider_reference',v_intent.provider_reference,
      'checkout_url',NULL,'customer_email',v_user.email,'payment_status',v_intent.status::text,
      'initialize_required',false,'recovery_required',false
    );
  END IF;

  -- First checkout must use the exact price version shown to the customer.
  SELECT * INTO v_price FROM public.service_pricing
   WHERE id=p_service_pricing_id AND service_id=v_request.service_id AND active=true
   FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SERVICE_PRICE_CHANGED'; END IF;

  INSERT INTO public.payment_intents(
    request_id,customer_id,provider,provider_reference,amount_minor,currency,status,
    service_pricing_id,checkout_initializing_at
  ) VALUES (
    p_request_id,p_customer_id,'paystack',NULL,v_price.amount_minor,v_price.currency,'created',
    v_price.id,pg_catalog.now()
  ) RETURNING * INTO v_intent;

  UPDATE public.payment_intents SET provider_reference='nh_' || v_intent.id::text
   WHERE id=v_intent.id RETURNING * INTO v_intent;

  RETURN pg_catalog.jsonb_build_object(
    'intent_id',v_intent.id,'request_id',v_request.id,'amount_minor',v_intent.amount_minor,
    'currency',pg_catalog.btrim(v_intent.currency::text),'provider_reference',v_intent.provider_reference,
    'checkout_url',NULL,'customer_email',v_user.email,'payment_status',v_intent.status::text,
    'initialize_required',true,'recovery_required',false,'initializing_at',v_intent.checkout_initializing_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.create_paystack_payment_intent(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_paystack_payment_intent(uuid,uuid,uuid) TO service_role;
DROP FUNCTION IF EXISTS public.create_paystack_payment_intent(uuid,uuid);

COMMIT;
