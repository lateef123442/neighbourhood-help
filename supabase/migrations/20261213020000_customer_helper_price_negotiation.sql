-- Customer/helper price negotiation for Neighbourhood Help.
-- All amounts are NGN minor units (kobo). No payment is initiated here.

ALTER TABLE public.service_requests
  ADD COLUMN IF NOT EXISTS customer_budget_minor bigint,
  ADD COLUMN IF NOT EXISTS agreed_price_minor bigint,
  ADD COLUMN IF NOT EXISTS agreed_currency character(3) NOT NULL DEFAULT 'NGN',
  ADD COLUMN IF NOT EXISTS price_agreed_at timestamptz;

ALTER TABLE public.service_requests
  ADD CONSTRAINT service_requests_customer_budget_positive
    CHECK (customer_budget_minor IS NULL OR customer_budget_minor BETWEEN 10000 AND 100000000000),
  ADD CONSTRAINT service_requests_agreed_price_positive
    CHECK (agreed_price_minor IS NULL OR agreed_price_minor BETWEEN 10000 AND 100000000000),
  ADD CONSTRAINT service_requests_price_agreement_consistent
    CHECK ((agreed_price_minor IS NULL AND price_agreed_at IS NULL) OR (agreed_price_minor IS NOT NULL AND price_agreed_at IS NOT NULL));

CREATE TABLE IF NOT EXISTS public.request_price_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.service_requests(id) ON DELETE CASCADE,
  request_offer_id uuid NOT NULL REFERENCES public.request_offers(id) ON DELETE CASCADE,
  helper_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  sender_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  sender_role text NOT NULL CHECK (sender_role IN ('customer','helper')),
  round_no integer NOT NULL CHECK (round_no BETWEEN 1 AND 20),
  amount_minor bigint NOT NULL CHECK (amount_minor BETWEEN 10000 AND 100000000000),
  currency character(3) NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 240),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','countered','accepted','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_offer_id, round_no)
);
CREATE INDEX IF NOT EXISTS request_price_proposals_latest_idx
  ON public.request_price_proposals(request_offer_id, round_no DESC);
CREATE INDEX IF NOT EXISTS request_price_proposals_request_idx
  ON public.request_price_proposals(request_id, created_at DESC);

ALTER TABLE public.request_price_proposals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.request_price_proposals FROM anon, authenticated;
GRANT ALL ON TABLE public.request_price_proposals TO service_role;

CREATE OR REPLACE FUNCTION public.submit_request_price_counteroffer(
  p_actor_id uuid,
  p_request_offer_id uuid,
  p_amount_minor bigint,
  p_message text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_offer public.request_offers%ROWTYPE;
  v_request public.service_requests%ROWTYPE;
  v_user public.users%ROWTYPE;
  v_actor_role text;
  v_latest public.request_price_proposals%ROWTYPE;
  v_round integer;
  v_proposal public.request_price_proposals%ROWTYPE;
BEGIN
  IF p_actor_id IS NULL OR p_request_offer_id IS NULL
     OR p_amount_minor IS NULL OR p_amount_minor < 10000 OR p_amount_minor > 100000000000
     OR coalesce(char_length(trim(p_message)),0) > 240 THEN
    RAISE EXCEPTION 'INVALID_PRICE_PROPOSAL';
  END IF;

  SELECT * INTO v_offer FROM public.request_offers
   WHERE id = p_request_offer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_OFFER_NOT_FOUND'; END IF;
  SELECT * INTO v_request FROM public.service_requests
   WHERE id = v_offer.request_id FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'matching'::public.request_status
     OR v_request.payment_state <> 'unpaid' THEN
    RAISE EXCEPTION 'PRICE_NEGOTIATION_CLOSED';
  END IF;
  IF v_offer.status <> 'offered'::public.offer_status OR v_offer.expires_at <= now() THEN
    RAISE EXCEPTION 'REQUEST_OFFER_EXPIRED';
  END IF;

  SELECT * INTO v_user FROM public.users
   WHERE id = p_actor_id AND status = 'active'::public.account_status AND deleted_at IS NULL
     AND email_verified_at IS NOT NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VERIFIED_ACCOUNT_REQUIRED'; END IF;

  IF p_actor_id = v_request.customer_id
     AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p_actor_id AND r.role = 'customer'::public.app_role) THEN
    v_actor_role := 'customer';
  ELSIF p_actor_id = v_offer.helper_id
     AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p_actor_id AND r.role = 'helper'::public.app_role)
     AND EXISTS (SELECT 1 FROM public.helper_profiles hp WHERE hp.user_id = p_actor_id
       AND hp.approval_state = 'approved'::public.helper_approval_state
       AND hp.photo_check_state = 'verified'::public.photo_check_state AND hp.verified_phone) THEN
    v_actor_role := 'helper';
  ELSE
    RAISE EXCEPTION 'PRICE_PROPOSAL_ACCESS_DENIED';
  END IF;

  SELECT * INTO v_latest FROM public.request_price_proposals
   WHERE request_offer_id = p_request_offer_id ORDER BY round_no DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    IF v_actor_role = 'customer' THEN RAISE EXCEPTION 'CUSTOMER_BUDGET_ALREADY_SUBMITTED'; END IF;
    v_round := 1;
  ELSE
    IF v_latest.status <> 'pending' OR v_latest.sender_role = v_actor_role THEN
      RAISE EXCEPTION 'WAITING_FOR_OTHER_SIDE';
    END IF;
    v_round := v_latest.round_no + 1;
    IF v_round > 20 THEN RAISE EXCEPTION 'NEGOTIATION_ROUND_LIMIT'; END IF;
    UPDATE public.request_price_proposals SET status = 'countered'
     WHERE id = v_latest.id AND status = 'pending';
  END IF;

  INSERT INTO public.request_price_proposals(
    request_id,request_offer_id,helper_id,sender_id,sender_role,round_no,
    amount_minor,currency,message,status
  ) VALUES (
    v_request.id,v_offer.id,v_offer.helper_id,p_actor_id,v_actor_role,v_round,
    p_amount_minor,'NGN',coalesce(trim(p_message),''),'pending'
  ) RETURNING * INTO v_proposal;

  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code,metadata)
  VALUES (p_actor_id,'request.price_counteroffered','service_request',v_request.id,
    'negotiated_price_proposal',jsonb_build_object('request_offer_id',v_offer.id,'proposal_id',v_proposal.id,
      'sender_role',v_actor_role,'round_no',v_round,'amount_minor',p_amount_minor));

  RETURN jsonb_build_object('id',v_proposal.id,'request_id',v_proposal.request_id,
    'request_offer_id',v_proposal.request_offer_id,'round_no',v_proposal.round_no,
    'sender_role',v_proposal.sender_role,'amount_minor',v_proposal.amount_minor,
    'currency',btrim(v_proposal.currency::text),'message',v_proposal.message,
    'status',v_proposal.status,'created_at',v_proposal.created_at);
END;
$function$;

CREATE OR REPLACE FUNCTION public.accept_negotiated_price_offer(
  p_actor_id uuid,
  p_request_offer_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_offer public.request_offers%ROWTYPE;
  v_request public.service_requests%ROWTYPE;
  v_user public.users%ROWTYPE;
  v_latest public.request_price_proposals%ROWTYPE;
  v_actor_role text;
  v_amount bigint;
  v_currency character(3) := 'NGN';
  v_quote_id uuid;
  v_quote_result jsonb;
  v_assignment_result jsonb;
BEGIN
  IF p_actor_id IS NULL OR p_request_offer_id IS NULL THEN RAISE EXCEPTION 'INVALID_PRICE_ACCEPTANCE'; END IF;
  SELECT * INTO v_offer FROM public.request_offers WHERE id = p_request_offer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_OFFER_NOT_FOUND'; END IF;
  SELECT * INTO v_request FROM public.service_requests WHERE id = v_offer.request_id FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'matching'::public.request_status
     OR v_request.payment_state <> 'unpaid' THEN RAISE EXCEPTION 'PRICE_NEGOTIATION_CLOSED'; END IF;
  IF v_offer.status <> 'offered'::public.offer_status OR v_offer.expires_at <= now() THEN
    RAISE EXCEPTION 'REQUEST_OFFER_EXPIRED';
  END IF;
  SELECT * INTO v_user FROM public.users
   WHERE id = p_actor_id AND status = 'active'::public.account_status
     AND deleted_at IS NULL AND email_verified_at IS NOT NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VERIFIED_ACCOUNT_REQUIRED'; END IF;

  IF p_actor_id = v_request.customer_id
     AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=p_actor_id AND r.role='customer'::public.app_role) THEN
    v_actor_role := 'customer';
  ELSIF p_actor_id = v_offer.helper_id
     AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=p_actor_id AND r.role='helper'::public.app_role)
     AND EXISTS (SELECT 1 FROM public.helper_profiles hp WHERE hp.user_id=p_actor_id
       AND hp.approval_state='approved'::public.helper_approval_state
       AND hp.photo_check_state='verified'::public.photo_check_state AND hp.verified_phone) THEN
    v_actor_role := 'helper';
  ELSE RAISE EXCEPTION 'PRICE_ACCEPTANCE_ACCESS_DENIED'; END IF;

  SELECT * INTO v_latest FROM public.request_price_proposals
   WHERE request_offer_id=p_request_offer_id ORDER BY round_no DESC LIMIT 1 FOR UPDATE;
  IF FOUND THEN
    IF v_latest.status <> 'pending' OR v_latest.sender_role = v_actor_role THEN
      RAISE EXCEPTION 'NO_OFFER_FROM_OTHER_SIDE';
    END IF;
    v_amount := v_latest.amount_minor;
    v_currency := v_latest.currency;
  ELSE
    IF v_actor_role <> 'helper' OR v_request.customer_budget_minor IS NULL THEN
      RAISE EXCEPTION 'CUSTOMER_BUDGET_NOT_AVAILABLE';
    END IF;
    v_amount := v_request.customer_budget_minor;
  END IF;
  IF v_amount < 10000 OR v_amount > 100000000000 THEN RAISE EXCEPTION 'INVALID_AGREED_PRICE'; END IF;

  -- Create and approve a request-scoped quote; approval creates the immutable
  -- service_pricing version consumed by the existing post-completion checkout.
  INSERT INTO public.service_quotes(
    request_id,customer_id,created_by,scope_description,labour_minor,
    materials_minor,transport_minor,platform_fee_minor,total_minor,currency,status
  ) VALUES (
    v_request.id,v_request.customer_id,p_actor_id,
    left(coalesce(nullif(trim(v_request.description),''),v_request.task_title),500),
    v_amount,0,0,0,v_amount,v_currency,'pending_customer_approval'
  ) RETURNING id INTO v_quote_id;

  v_quote_result := public.customer_respond_service_quote(v_request.customer_id,v_quote_id,'approved');
  IF coalesce(v_quote_result->>'status','') <> 'approved'
     OR nullif(v_quote_result->>'pricing_id','') IS NULL THEN
    RAISE EXCEPTION 'PRICE_LOCK_FAILED';
  END IF;

  UPDATE public.service_requests
     SET agreed_price_minor=v_amount,agreed_currency=v_currency,price_agreed_at=now(),updated_at=now()
   WHERE id=v_request.id;

  -- The assignment insert is protected by a trigger requiring the price lock.
  v_assignment_result := public.respond_to_helper_offer(v_offer.helper_id,v_offer.id,true);
  IF coalesce((v_assignment_result->>'success')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'HELPER_ASSIGNMENT_FAILED';
  END IF;

  IF v_latest.id IS NOT NULL THEN
    UPDATE public.request_price_proposals SET status='accepted'
     WHERE id=v_latest.id AND status='pending';
  END IF;
  UPDATE public.request_price_proposals SET status='rejected'
   WHERE request_id=v_request.id AND status='pending'
     AND (v_latest.id IS NULL OR id<>v_latest.id);

  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code,metadata)
  VALUES (p_actor_id,'request.price_agreed','service_request',v_request.id,
    'customer_helper_price_agreement',jsonb_build_object('amount_minor',v_amount,'currency',btrim(v_currency::text),
      'request_offer_id',v_offer.id,'quote_id',v_quote_id));

  RETURN jsonb_build_object('success',true,'requestId',v_request.id,
    'assignmentId',v_assignment_result->>'assignmentId','agreedPriceMinor',v_amount,
    'currency',btrim(v_currency::text),'pricingId',v_quote_result->>'pricing_id');
END;
$function$;

CREATE OR REPLACE FUNCTION public.require_agreed_price_before_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_request public.service_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_request FROM public.service_requests WHERE id=NEW.request_id FOR SHARE;
  IF NOT FOUND OR v_request.agreed_price_minor IS NULL OR v_request.price_agreed_at IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.service_pricing sp WHERE sp.request_id=NEW.request_id
       AND sp.service_id=v_request.service_id AND sp.active=true
       AND sp.amount_minor=v_request.agreed_price_minor AND sp.currency=v_request.agreed_currency) THEN
    RAISE EXCEPTION 'NEGOTIATED_PRICE_REQUIRED_BEFORE_ASSIGNMENT';
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS assignments_require_agreed_price ON public.assignments;
CREATE TRIGGER assignments_require_agreed_price
  BEFORE INSERT ON public.assignments
  FOR EACH ROW EXECUTE FUNCTION public.require_agreed_price_before_assignment();

REVOKE ALL ON FUNCTION public.submit_request_price_counteroffer(uuid,uuid,bigint,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.accept_negotiated_price_offer(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.require_agreed_price_before_assignment() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.submit_request_price_counteroffer(uuid,uuid,bigint,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.accept_negotiated_price_offer(uuid,uuid) TO service_role;


CREATE OR REPLACE FUNCTION public.create_customer_service_request(p_customer_id uuid, p_service_id text, p_area_name text, p_description text, p_address text, p_preferred_window text, p_scheduled_at timestamp with time zone, p_idempotency_key text, p_customer_budget_minor bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_account_status public.account_status;
  v_has_customer_role boolean;
  v_service_name text;
  v_service_id text;
  v_area_id uuid;
  v_area_name text;
  v_description text;
  v_digest text;
  v_request_material jsonb;
  v_existing public.idempotency_keys%ROWTYPE;
  v_request public.service_requests%ROWTYPE;
  v_body jsonb;
BEGIN
  IF p_customer_id IS NULL
     OR p_service_id IS NULL OR length(trim(p_service_id)) < 1 OR length(trim(p_service_id)) > 64
     OR p_area_name IS NULL OR length(trim(p_area_name)) < 1 OR length(trim(p_area_name)) > 80
     OR p_address IS NULL OR length(trim(p_address)) < 5 OR length(trim(p_address)) > 300
     OR p_preferred_window IS NULL OR length(trim(p_preferred_window)) < 1 OR length(trim(p_preferred_window)) > 120
     OR p_description IS NULL OR length(trim(p_description)) > 2000
     OR p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 12 OR length(trim(p_idempotency_key)) > 128
     OR p_customer_budget_minor IS NULL OR p_customer_budget_minor < 10000 OR p_customer_budget_minor > 100000000000
  THEN
    RAISE EXCEPTION 'INVALID_REQUEST_INPUT';
  END IF;

  IF p_scheduled_at IS NOT NULL AND p_scheduled_at <= now() THEN
    RAISE EXCEPTION 'INVALID_SCHEDULED_TIME';
  END IF;

  SELECT u.status
    INTO v_account_status
    FROM public.users AS u
   WHERE u.id = p_customer_id
     AND u.deleted_at IS NULL;

  IF NOT FOUND OR v_account_status <> 'active'::public.account_status THEN
    RAISE EXCEPTION 'ACTIVE_CUSTOMER_ACCOUNT_REQUIRED';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.user_roles AS r
     WHERE r.user_id = p_customer_id
       AND r.role = 'customer'::public.app_role
  ) INTO v_has_customer_role;

  IF NOT v_has_customer_role THEN
    RAISE EXCEPTION 'CUSTOMER_ROLE_REQUIRED';
  END IF;

  SELECT s.id, s.name, a.id, a.name
    INTO v_service_id, v_service_name, v_area_id, v_area_name
    FROM public.services AS s
    CROSS JOIN public.areas AS a
   WHERE s.id = trim(p_service_id)
     AND s.active = true
     AND lower(a.name) = lower(trim(p_area_name))
     AND a.active = true
   LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_SERVICE_OR_AREA';
  END IF;

  v_description := coalesce(nullif(trim(p_description), ''), v_service_name);
  v_request_material := pg_catalog.jsonb_build_object(
    'serviceId', v_service_id,
    'description', v_description,
    'area', v_area_name,
    'address', trim(p_address),
    'preferredWindow', trim(p_preferred_window),
    'scheduledAt', p_scheduled_at,
    'customerBudgetMinor', p_customer_budget_minor
  );
  v_digest := pg_catalog.md5(v_request_material::text)
              || pg_catalog.md5('neighbourhood-help:' || v_request_material::text);

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      p_customer_id::text || ':POST:/v1/requests:' || trim(p_idempotency_key),
      0
    )
  );

  DELETE FROM public.idempotency_keys
   WHERE actor_id = p_customer_id
     AND route_key = 'POST:/v1/requests'
     AND idempotency_key = trim(p_idempotency_key)
     AND expires_at <= now();

  SELECT *
    INTO v_existing
    FROM public.idempotency_keys
   WHERE actor_id = p_customer_id
     AND route_key = 'POST:/v1/requests'
     AND idempotency_key = trim(p_idempotency_key)
   FOR UPDATE;

  IF FOUND THEN
    IF v_existing.request_digest <> v_digest THEN
      RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED';
    END IF;
    IF v_existing.response_body IS NULL THEN
      RAISE EXCEPTION 'REQUEST_IN_PROGRESS';
    END IF;
    RETURN pg_catalog.jsonb_build_object(
      'body', v_existing.response_body,
      'status', coalesce(v_existing.response_status, 201),
      'replay', true
    );
  END IF;

  INSERT INTO public.idempotency_keys (
    actor_id, route_key, idempotency_key, request_digest, expires_at
  ) VALUES (
    p_customer_id, 'POST:/v1/requests', trim(p_idempotency_key), v_digest,
    now() + interval '24 hours'
  );

  INSERT INTO public.service_requests (
    customer_id, service_id, area_id, task_title, description,
    address_snapshot, preferred_window, scheduled_at, status, customer_budget_minor
  ) VALUES (
    p_customer_id, v_service_id, v_area_id,
    left(v_description, 54), v_description,
    pg_catalog.jsonb_build_object('address', trim(p_address), 'area', v_area_name),
    trim(p_preferred_window), p_scheduled_at, 'matching'::public.request_status, p_customer_budget_minor
  )
  RETURNING * INTO v_request;

  INSERT INTO public.request_status_events (
    request_id, from_status, to_status, actor_id, reason_code
  ) VALUES (
    v_request.id, NULL, 'matching'::public.request_status,
    p_customer_id, 'customer_request_created'
  );

  INSERT INTO public.audit_events (
    actor_id, action, resource_type, resource_id, reason_code
  ) VALUES (
    p_customer_id, 'request.created', 'service_request',
    v_request.id, 'customer_submission'
  );

  INSERT INTO public.outbox_events (
    event_type, aggregate_type, aggregate_id, payload
  ) VALUES (
    'request.created', 'service_request', v_request.id,
    pg_catalog.jsonb_build_object(
      'requestId', v_request.id,
      'customerId', p_customer_id,
      'serviceId', v_service_id,
      'areaId', v_area_id
    )
  );

  v_body := pg_catalog.jsonb_build_object(
    'data', pg_catalog.jsonb_build_object(
      'id', v_request.id,
      'service_id', v_request.service_id,
      'service_name', v_service_name,
      'area_id', v_request.area_id,
      'area', v_area_name,
      'task_title', v_request.task_title,
      'description', v_request.description,
      'address_snapshot', v_request.address_snapshot,
      'preferred_window', v_request.preferred_window,
      'scheduled_at', v_request.scheduled_at,
      'status', v_request.status,
      'customer_budget_minor', v_request.customer_budget_minor,
      'agreed_price_minor', v_request.agreed_price_minor,
      'agreed_currency', v_request.agreed_currency,
      'created_at', v_request.created_at
    )
  );

  UPDATE public.idempotency_keys
     SET response_body = v_body, response_status = 201
   WHERE actor_id = p_customer_id
     AND route_key = 'POST:/v1/requests'
     AND idempotency_key = trim(p_idempotency_key);

  RETURN pg_catalog.jsonb_build_object('body', v_body, 'status', 201, 'replay', false);
END;
$function$;
REVOKE ALL ON FUNCTION public.create_customer_service_request(uuid,text,text,text,text,text,timestamp with time zone,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_customer_service_request(uuid,text,text,text,text,text,timestamp with time zone,text,bigint) TO service_role;
