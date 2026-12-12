-- Restores the source for the already-applied 0019 privacy request migration.
BEGIN;

CREATE TABLE IF NOT EXISTS public.privacy_requests (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  request_type text NOT NULL,
  status text NOT NULL DEFAULT 'requested',
  reason text,
  requested_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  completed_at timestamp with time zone,
  handled_by uuid,
  result_reference text,
  CONSTRAINT privacy_requests_pkey PRIMARY KEY (id),
  CONSTRAINT privacy_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT,
  CONSTRAINT privacy_requests_handled_by_fkey FOREIGN KEY (handled_by) REFERENCES public.users(id) ON DELETE SET NULL,
  CONSTRAINT privacy_requests_request_type_check CHECK (request_type = ANY (ARRAY['data_export'::text, 'account_deletion'::text])),
  CONSTRAINT privacy_requests_status_check CHECK (status = ANY (ARRAY['requested'::text, 'processing'::text, 'completed'::text, 'rejected'::text, 'cancelled'::text])),
  CONSTRAINT privacy_requests_reason_length CHECK (reason IS NULL OR length(reason) <= 500)
);

CREATE UNIQUE INDEX IF NOT EXISTS privacy_requests_one_pending_idx ON public.privacy_requests USING btree (user_id, request_type) WHERE status = ANY (ARRAY['requested'::text, 'processing'::text]);
CREATE INDEX IF NOT EXISTS privacy_requests_user_created_idx ON public.privacy_requests USING btree (user_id, requested_at DESC);
ALTER TABLE public.privacy_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.privacy_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.privacy_requests TO service_role;

CREATE OR REPLACE FUNCTION public.create_customer_privacy_request(p_user_id uuid, p_request_type text, p_reason text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user public.users%ROWTYPE;
  v_request public.privacy_requests%ROWTYPE;
BEGIN
  IF p_user_id IS NULL OR p_request_type NOT IN ('data_export','account_deletion')
     OR (p_reason IS NOT NULL AND pg_catalog.length(p_reason) > 500)
  THEN RAISE EXCEPTION 'INVALID_PRIVACY_REQUEST'; END IF;

  SELECT * INTO v_user FROM public.users
   WHERE id=p_user_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR v_user.status <> 'active'::public.account_status OR v_user.email_verified_at IS NULL
  THEN RAISE EXCEPTION 'ACTIVE_VERIFIED_ACCOUNT_REQUIRED'; END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));

  SELECT * INTO v_request FROM public.privacy_requests
   WHERE user_id=p_user_id AND request_type=p_request_type
     AND status IN ('requested','processing')
   ORDER BY requested_at DESC LIMIT 1 FOR UPDATE;
  IF FOUND THEN
    RETURN pg_catalog.jsonb_build_object('id',v_request.id,'request_type',v_request.request_type,'status',v_request.status,
      'requested_at',v_request.requested_at,'already_pending',true);
  END IF;

  INSERT INTO public.privacy_requests(user_id,request_type,reason)
  VALUES(p_user_id,p_request_type,NULLIF(pg_catalog.btrim(COALESCE(p_reason,'')),''))
  RETURNING * INTO v_request;

  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code)
  VALUES(p_user_id,'privacy.request_created','privacy_request',v_request.id,p_request_type);
  INSERT INTO public.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  VALUES('privacy.request_created','privacy_request',v_request.id,
    pg_catalog.jsonb_build_object('requestId',v_request.id,'userId',p_user_id,'requestType',p_request_type));

  RETURN pg_catalog.jsonb_build_object('id',v_request.id,'request_type',v_request.request_type,'status',v_request.status,
    'requested_at',v_request.requested_at,'already_pending',false);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_customer_privacy_request(p_user_id uuid, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_request public.privacy_requests%ROWTYPE;
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL THEN RAISE EXCEPTION 'INVALID_PRIVACY_REQUEST'; END IF;
  SELECT * INTO v_request FROM public.privacy_requests
   WHERE id=p_request_id AND user_id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PRIVACY_REQUEST_NOT_FOUND'; END IF;
  IF v_request.status <> 'requested' THEN RAISE EXCEPTION 'PRIVACY_REQUEST_NOT_CANCELLABLE'; END IF;

  UPDATE public.privacy_requests SET status='cancelled',updated_at=pg_catalog.now()
   WHERE id=p_request_id RETURNING * INTO v_request;
  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code)
  VALUES(p_user_id,'privacy.request_cancelled','privacy_request',p_request_id,v_request.request_type);
  INSERT INTO public.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  VALUES('privacy.request_cancelled','privacy_request',p_request_id,
    pg_catalog.jsonb_build_object('requestId',p_request_id,'userId',p_user_id,'requestType',v_request.request_type));
  RETURN pg_catalog.jsonb_build_object('id',v_request.id,'status',v_request.status,'updated_at',v_request.updated_at);
END;
$function$;

REVOKE ALL ON FUNCTION public.create_customer_privacy_request(uuid,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cancel_customer_privacy_request(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_customer_privacy_request(uuid,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_customer_privacy_request(uuid,uuid) TO service_role;
COMMIT;
