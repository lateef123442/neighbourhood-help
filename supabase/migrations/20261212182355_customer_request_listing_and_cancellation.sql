CREATE OR REPLACE FUNCTION public.cancel_customer_service_request(p_customer_id uuid, p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE v_request public.service_requests%ROWTYPE;
BEGIN
 IF p_customer_id IS NULL OR p_request_id IS NULL THEN RAISE EXCEPTION 'INVALID_CANCEL_INPUT'; END IF;
 SELECT * INTO v_request FROM public.service_requests WHERE id=p_request_id AND customer_id=p_customer_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_NOT_FOUND'; END IF;
 IF v_request.status <> 'matching'::public.request_status THEN RAISE EXCEPTION 'REQUEST_NOT_CANCELLABLE'; END IF;
 UPDATE public.service_requests SET status='cancelled'::public.request_status,cancelled_at=now(),updated_at=now()
 WHERE id=p_request_id RETURNING * INTO v_request;
 INSERT INTO public.request_status_events(request_id,from_status,to_status,actor_id,reason_code)
 VALUES(v_request.id,'matching'::public.request_status,'cancelled'::public.request_status,p_customer_id,'customer_cancelled_before_assignment');
 INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code)
 VALUES(p_customer_id,'request.cancelled','service_request',v_request.id,'customer_cancellation');
 INSERT INTO public.outbox_events(event_type,aggregate_type,aggregate_id,payload)
 VALUES('request.cancelled','service_request',v_request.id,pg_catalog.jsonb_build_object('requestId',v_request.id,'customerId',p_customer_id));
 RETURN pg_catalog.jsonb_build_object('id',v_request.id,'status',v_request.status,'cancelled_at',v_request.cancelled_at);
END;
$function$;
REVOKE ALL ON FUNCTION public.cancel_customer_service_request(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_customer_service_request(uuid,uuid) TO service_role;
