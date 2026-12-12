CREATE OR REPLACE FUNCTION public.cancel_customer_service_request(p_customer_id uuid, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_request public.service_requests%ROWTYPE;
  v_assignment public.assignments%ROWTYPE;
  v_from_status public.request_status;
  v_reason_code text;
BEGIN
  IF p_customer_id IS NULL OR p_request_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_CANCEL_INPUT';
  END IF;

  SELECT *
    INTO v_request
    FROM public.service_requests
   WHERE id = p_request_id
     AND customer_id = p_customer_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'REQUEST_NOT_FOUND';
  END IF;

  v_from_status := v_request.status;
  IF v_from_status NOT IN ('matching'::public.request_status, 'assigned'::public.request_status) THEN
    RAISE EXCEPTION 'REQUEST_NOT_CANCELLABLE';
  END IF;

  IF v_from_status = 'assigned'::public.request_status THEN
    SELECT *
      INTO v_assignment
      FROM public.assignments
     WHERE request_id = p_request_id
       AND status = 'assigned'::public.assignment_status
     FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'REQUEST_ASSIGNMENT_INCONSISTENT';
    END IF;

    UPDATE public.assignments
       SET status = 'cancelled'::public.assignment_status,
           ended_at = pg_catalog.now()
     WHERE id = v_assignment.id;
    v_reason_code := 'customer_cancelled_after_assignment';
  ELSE
    v_reason_code := 'customer_cancelled_before_assignment';
  END IF;

  UPDATE public.request_offers
     SET status = 'withdrawn'::public.offer_status,
         responded_at = COALESCE(responded_at, pg_catalog.now())
   WHERE request_id = p_request_id
     AND status IN ('offered'::public.offer_status, 'accepted'::public.offer_status);

  UPDATE public.service_requests
     SET status = 'cancelled'::public.request_status,
         cancelled_at = pg_catalog.now(),
         updated_at = pg_catalog.now()
   WHERE id = p_request_id
   RETURNING * INTO v_request;

  INSERT INTO public.request_status_events(request_id, from_status, to_status, actor_id, reason_code)
  VALUES (v_request.id, v_from_status, 'cancelled'::public.request_status, p_customer_id, v_reason_code);

  INSERT INTO public.audit_events(actor_id, action, resource_type, resource_id, reason_code)
  VALUES (p_customer_id, 'request.cancelled', 'service_request', v_request.id, 'customer_cancellation');

  INSERT INTO public.outbox_events(event_type, aggregate_type, aggregate_id, payload)
  VALUES (
    'request.cancelled',
    'service_request',
    v_request.id,
    pg_catalog.jsonb_build_object(
      'requestId', v_request.id,
      'customerId', p_customer_id,
      'previousStatus', v_from_status::text,
      'reason', v_reason_code
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'id', v_request.id,
    'status', v_request.status,
    'cancelled_at', v_request.cancelled_at,
    'previous_status', v_from_status::text
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_customer_service_request(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_customer_service_request(uuid, uuid) TO service_role;
