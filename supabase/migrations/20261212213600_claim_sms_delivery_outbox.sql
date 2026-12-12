-- Migration 0022: concurrency-safe claim RPC for opt-in SMS delivery.
BEGIN;
CREATE OR REPLACE FUNCTION public.claim_sms_delivery_outbox(p_limit integer DEFAULT 25)
RETURNS TABLE(id uuid,notification_id uuid,user_id uuid,attempts integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN RAISE EXCEPTION 'INVALID_SMS_BATCH_SIZE'; END IF;
  RETURN QUERY
  WITH picked AS (
    SELECT q.id FROM public.sms_delivery_outbox q
     WHERE q.attempts < 10 AND (
       (q.status IN ('pending','failed') AND q.available_at <= pg_catalog.now())
       OR (q.status='processing' AND q.locked_at < pg_catalog.now()-interval '10 minutes')
     )
     ORDER BY q.available_at,q.created_at
     LIMIT p_limit FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE public.sms_delivery_outbox q SET status='processing',locked_at=pg_catalog.now(),attempts=q.attempts+1,last_error_code=NULL
     FROM picked WHERE q.id=picked.id
     RETURNING q.id,q.notification_id,q.user_id,q.attempts
  ) SELECT claimed.id,claimed.notification_id,claimed.user_id,claimed.attempts FROM claimed;
END;
$function$;
REVOKE ALL ON FUNCTION public.claim_sms_delivery_outbox(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_sms_delivery_outbox(integer) TO service_role;
COMMIT;
