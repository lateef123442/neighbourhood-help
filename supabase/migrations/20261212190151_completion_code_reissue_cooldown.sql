CREATE OR REPLACE FUNCTION public.store_customer_completion_token(p_customer_id uuid, p_request_id uuid, p_token_hash text, p_expires_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_request public.service_requests%ROWTYPE;
  v_previous_created_at timestamptz;
BEGIN
  IF p_customer_id IS NULL OR p_request_id IS NULL OR p_token_hash IS NULL
     OR p_token_hash !~ '^[0-9a-f]{64}$'
     OR p_expires_at <= pg_catalog.now()
     OR p_expires_at > pg_catalog.now() + interval '15 minutes'
  THEN RAISE EXCEPTION 'INVALID_COMPLETION_TOKEN_INPUT'; END IF;

  SELECT * INTO v_request FROM public.service_requests
   WHERE id = p_request_id AND customer_id = p_customer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_NOT_FOUND'; END IF;
  IF v_request.status <> 'awaiting_confirmation'::public.request_status THEN
    RAISE EXCEPTION 'REQUEST_NOT_AWAITING_CONFIRMATION';
  END IF;

  SELECT created_at INTO v_previous_created_at
    FROM public.completion_tokens
   WHERE request_id = p_request_id
   ORDER BY created_at DESC
   LIMIT 1
   FOR UPDATE;

  IF FOUND AND v_previous_created_at > pg_catalog.now() - interval '60 seconds' THEN
    RAISE EXCEPTION 'COMPLETION_CODE_RATE_LIMIT';
  END IF;

  UPDATE public.completion_tokens
     SET consumed_at = COALESCE(consumed_at, pg_catalog.now())
   WHERE request_id = p_request_id AND consumed_at IS NULL;

  INSERT INTO public.completion_tokens(request_id, token_hash, expires_at, attempt_count, consumed_at)
  VALUES (p_request_id, p_token_hash, p_expires_at, 0, NULL);

  INSERT INTO public.audit_events(actor_id, action, resource_type, resource_id, reason_code)
  VALUES (p_customer_id, 'completion_code.issued', 'service_request', p_request_id, 'customer_generated_code');

  RETURN pg_catalog.jsonb_build_object('requestId', p_request_id, 'expiresAt', p_expires_at);
END;
$function$;

REVOKE ALL ON FUNCTION public.store_customer_completion_token(uuid, uuid, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.store_customer_completion_token(uuid, uuid, text, timestamptz) TO service_role;
