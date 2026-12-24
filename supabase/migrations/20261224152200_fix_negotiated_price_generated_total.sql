-- Fix negotiated-price acceptance: service_quotes.total_minor is a generated column.
-- PostgreSQL calculates it from labour_minor + materials_minor + transport_minor + platform_fee_minor.
CREATE OR REPLACE FUNCTION public.accept_negotiated_price_offer(
  p_actor_id uuid,
  p_request_offer_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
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
  IF p_actor_id IS NULL OR p_request_offer_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_PRICE_ACCEPTANCE';
  END IF;

  SELECT * INTO v_offer
  FROM public.request_offers
  WHERE id = p_request_offer_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_OFFER_NOT_FOUND'; END IF;

  SELECT * INTO v_request
  FROM public.service_requests
  WHERE id = v_offer.request_id
  FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'matching'::public.request_status
     OR v_request.payment_state <> 'unpaid' THEN
    RAISE EXCEPTION 'PRICE_NEGOTIATION_CLOSED';
  END IF;

  IF v_offer.status <> 'offered'::public.offer_status OR v_offer.expires_at <= now() THEN
    RAISE EXCEPTION 'REQUEST_OFFER_EXPIRED';
  END IF;

  SELECT * INTO v_user
  FROM public.users
  WHERE id = p_actor_id
    AND status = 'active'::public.account_status
    AND deleted_at IS NULL
    AND email_verified_at IS NOT NULL
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VERIFIED_ACCOUNT_REQUIRED'; END IF;

  IF p_actor_id = v_request.customer_id
     AND EXISTS (
       SELECT 1 FROM public.user_roles r
       WHERE r.user_id = p_actor_id AND r.role = 'customer'::public.app_role
     ) THEN
    v_actor_role := 'customer';
  ELSIF p_actor_id = v_offer.helper_id
     AND EXISTS (
       SELECT 1 FROM public.user_roles r
       WHERE r.user_id = p_actor_id AND r.role = 'helper'::public.app_role
     )
     AND EXISTS (
       SELECT 1 FROM public.helper_profiles hp
       WHERE hp.user_id = p_actor_id
         AND hp.approval_state = 'approved'::public.helper_approval_state
         AND EXISTS (
           SELECT 1 FROM public.helper_private_identity pi
           WHERE pi.user_id = hp.user_id AND pi.manual_nin_status = 'verified'
         )
     ) THEN
    v_actor_role := 'helper';
  ELSE
    RAISE EXCEPTION 'PRICE_ACCEPTANCE_ACCESS_DENIED';
  END IF;

  SELECT * INTO v_latest
  FROM public.request_price_proposals
  WHERE request_offer_id = p_request_offer_id
  ORDER BY round_no DESC
  LIMIT 1
  FOR UPDATE;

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

  IF v_amount < 10000 OR v_amount > 100000000000 THEN
    RAISE EXCEPTION 'INVALID_AGREED_PRICE';
  END IF;

  -- total_minor is GENERATED ALWAYS and must not be supplied in this INSERT.
  INSERT INTO public.service_quotes(
    request_id,
    customer_id,
    created_by,
    scope_description,
    labour_minor,
    materials_minor,
    transport_minor,
    platform_fee_minor,
    currency,
    status
  ) VALUES (
    v_request.id,
    v_request.customer_id,
    p_actor_id,
    left(coalesce(nullif(trim(v_request.description), ''), v_request.task_title), 500),
    v_amount,
    0,
    0,
    0,
    v_currency,
    'pending_customer_approval'
  )
  RETURNING id INTO v_quote_id;

  v_quote_result := public.customer_respond_service_quote(
    v_request.customer_id,
    v_quote_id,
    'approved'
  );
  IF coalesce(v_quote_result->>'status', '') <> 'approved'
     OR nullif(v_quote_result->>'pricing_id', '') IS NULL THEN
    RAISE EXCEPTION 'PRICE_LOCK_FAILED';
  END IF;

  UPDATE public.service_requests
  SET agreed_price_minor = v_amount,
      agreed_currency = v_currency,
      price_agreed_at = now(),
      updated_at = now()
  WHERE id = v_request.id;

  v_assignment_result := public.respond_to_helper_offer(v_offer.helper_id, v_offer.id, true);
  IF coalesce((v_assignment_result->>'success')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'HELPER_ASSIGNMENT_FAILED';
  END IF;

  IF v_latest.id IS NOT NULL THEN
    UPDATE public.request_price_proposals
    SET status = 'accepted'
    WHERE id = v_latest.id AND status = 'pending';
  END IF;

  UPDATE public.request_price_proposals
  SET status = 'rejected'
  WHERE request_id = v_request.id
    AND status = 'pending'
    AND (v_latest.id IS NULL OR id <> v_latest.id);

  INSERT INTO public.audit_events(
    actor_id, action, resource_type, resource_id, reason_code, metadata
  ) VALUES (
    p_actor_id,
    'request.price_agreed',
    'service_request',
    v_request.id,
    'customer_helper_price_agreement',
    jsonb_build_object(
      'amount_minor', v_amount,
      'currency', btrim(v_currency::text),
      'request_offer_id', v_offer.id,
      'quote_id', v_quote_id
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'requestId', v_request.id,
    'assignmentId', v_assignment_result->>'assignmentId',
    'agreedPriceMinor', v_amount,
    'currency', btrim(v_currency::text),
    'pricingId', v_quote_result->>'pricing_id'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.accept_negotiated_price_offer(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_negotiated_price_offer(uuid, uuid)
  TO service_role;
