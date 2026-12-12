ALTER TABLE public.service_requests
  ADD COLUMN IF NOT EXISTS matching_checked_at timestamptz;

CREATE INDEX IF NOT EXISTS service_requests_matching_retry_idx
  ON public.service_requests (matching_checked_at, created_at)
  WHERE status = 'matching'::public.request_status;

CREATE INDEX IF NOT EXISTS outbox_events_pending_idx
  ON public.outbox_events (available_at, created_at)
  WHERE published_at IS NULL;

CREATE INDEX IF NOT EXISTS notifications_user_created_idx
  ON public.notifications (user_id, created_at DESC);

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

CREATE OR REPLACE FUNCTION public.process_neighbourhood_help_operations(p_limit integer DEFAULT 100)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  v_expired integer := 0;
  v_matched integer := 0;
  v_requests_checked integer := 0;
  v_events_processed integer := 0;
  v_notifications_created integer := 0;
  v_request_id uuid;
  v_event public.outbox_events%ROWTYPE;
  v_recipients uuid[];
  v_recipient uuid;
  v_supported boolean;
  v_payload jsonb;
  v_inserted integer;
BEGIN
  UPDATE public.request_offers
     SET status = 'expired'::public.offer_status,
         responded_at = COALESCE(responded_at, pg_catalog.now())
   WHERE status = 'offered'::public.offer_status
     AND expires_at <= pg_catalog.now();
  GET DIAGNOSTICS v_expired = ROW_COUNT;

  FOR v_request_id IN
    SELECT sr.id
      FROM public.service_requests AS sr
     WHERE sr.status = 'matching'::public.request_status
       AND sr.created_at >= pg_catalog.now() - interval '24 hours'
       AND COALESCE(sr.matching_checked_at, sr.created_at) <= pg_catalog.now() - interval '5 minutes'
       AND NOT EXISTS (
         SELECT 1 FROM public.request_offers AS ro
          WHERE ro.request_id = sr.id
            AND ro.status = 'offered'::public.offer_status
            AND ro.expires_at > pg_catalog.now()
       )
       AND (SELECT pg_catalog.count(*) FROM public.request_offers AS all_offers WHERE all_offers.request_id = sr.id) < 15
     ORDER BY COALESCE(sr.matching_checked_at, sr.created_at), sr.created_at
     LIMIT v_limit
     FOR UPDATE OF sr SKIP LOCKED
  LOOP
    PERFORM public.match_service_request_to_helpers(v_request_id);
    v_requests_checked := v_requests_checked + 1;
  END LOOP;

  FOR v_event IN
    SELECT *
      FROM public.outbox_events
     WHERE published_at IS NULL
       AND available_at <= pg_catalog.now()
       AND attempts < 10
     ORDER BY created_at
     LIMIT v_limit
     FOR UPDATE SKIP LOCKED
  LOOP
    v_recipients := ARRAY[]::uuid[];
    v_supported := true;

    IF v_event.event_type IN ('request.created', 'request.assigned', 'request.status_updated', 'request.completed') THEN
      SELECT COALESCE(pg_catalog.array_agg(DISTINCT recipient_id), ARRAY[]::uuid[])
        INTO v_recipients
        FROM (
          SELECT sr.customer_id AS recipient_id
            FROM public.service_requests AS sr
           WHERE sr.id = v_event.aggregate_id
          UNION ALL
          SELECT ass.helper_id AS recipient_id
            FROM public.assignments AS ass
           WHERE ass.request_id = v_event.aggregate_id
             AND ass.status <> 'cancelled'::public.assignment_status
          UNION ALL
          SELECT (v_event.payload->>'helperId')::uuid AS recipient_id
           WHERE COALESCE(v_event.payload->>'helperId', '') ~* '^[0-9a-f-]{36}$'
        ) AS recipients
       WHERE recipient_id IS NOT NULL;

    ELSIF v_event.event_type = 'request.offers_created' THEN
      SELECT COALESCE(pg_catalog.array_agg(DISTINCT ro.helper_id), ARRAY[]::uuid[])
        INTO v_recipients
        FROM public.request_offers AS ro
       WHERE ro.request_id = v_event.aggregate_id
         AND ro.status = 'offered'::public.offer_status
         AND ro.expires_at > pg_catalog.now();

    ELSIF v_event.event_type = 'request.cancelled' THEN
      SELECT COALESCE(pg_catalog.array_agg(DISTINCT recipient_id), ARRAY[]::uuid[])
        INTO v_recipients
        FROM (
          SELECT sr.customer_id AS recipient_id
            FROM public.service_requests AS sr
           WHERE sr.id = v_event.aggregate_id
          UNION ALL
          SELECT ass.helper_id AS recipient_id
            FROM public.assignments AS ass
           WHERE ass.request_id = v_event.aggregate_id
          UNION ALL
          SELECT ro.helper_id AS recipient_id
            FROM public.request_offers AS ro
           WHERE ro.request_id = v_event.aggregate_id
             AND ro.status = 'withdrawn'::public.offer_status
        ) AS recipients
       WHERE recipient_id IS NOT NULL;

    ELSIF v_event.event_type IN ('helper.offer_declined', 'request.offer_declined') THEN
      SELECT COALESCE(pg_catalog.array_agg(DISTINCT sr.customer_id), ARRAY[]::uuid[])
        INTO v_recipients
        FROM public.service_requests AS sr
       WHERE sr.id = v_event.aggregate_id;

    ELSIF v_event.event_type IN ('helper_application.submitted', 'helper_application.decision_recorded', 'helper_evidence.scan_completed', 'helper_evidence.reviewed') THEN
      SELECT COALESCE(pg_catalog.array_agg(DISTINCT ha.user_id), ARRAY[]::uuid[])
        INTO v_recipients
        FROM public.helper_applications AS ha
       WHERE ha.id = v_event.aggregate_id;

    ELSIF v_event.event_type = 'helper.availability_changed' THEN
      IF COALESCE(v_event.payload->>'helperId', '') ~* '^[0-9a-f-]{36}$' THEN
        v_recipients := ARRAY[(v_event.payload->>'helperId')::uuid];
      END IF;

    ELSE
      v_supported := false;
    END IF;

    IF NOT v_supported THEN
      UPDATE public.outbox_events
         SET attempts = attempts + 1,
             available_at = pg_catalog.now() + interval '15 minutes',
             last_error_code = 'UNHANDLED_NOTIFICATION_EVENT'
       WHERE id = v_event.id;
      CONTINUE;
    END IF;

    v_payload := pg_catalog.jsonb_build_object(
      'eventId', v_event.id,
      'eventType', v_event.event_type,
      'aggregateType', v_event.aggregate_type,
      'aggregateId', v_event.aggregate_id,
      'createdAt', v_event.created_at
    );

    FOREACH v_recipient IN ARRAY COALESCE(v_recipients, ARRAY[]::uuid[])
    LOOP
      INSERT INTO public.notifications(user_id, kind, payload_reference)
      SELECT v_recipient, v_event.event_type, v_payload
       WHERE NOT EXISTS (
         SELECT 1 FROM public.notifications AS existing
          WHERE existing.user_id = v_recipient
            AND existing.payload_reference->>'eventId' = v_event.id::text
       );
      GET DIAGNOSTICS v_inserted = ROW_COUNT;
      v_notifications_created := v_notifications_created + v_inserted;
    END LOOP;

    UPDATE public.outbox_events
       SET published_at = pg_catalog.now(),
           attempts = attempts + 1,
           last_error_code = CASE WHEN COALESCE(pg_catalog.array_length(v_recipients, 1), 0) = 0 THEN 'NO_NOTIFICATION_RECIPIENT' ELSE NULL END
     WHERE id = v_event.id;
    v_events_processed := v_events_processed + 1;
  END LOOP;

  RETURN pg_catalog.jsonb_build_object(
    'offers_expired', v_expired,
    'matching_requests_checked', v_requests_checked,
    'outbox_events_processed', v_events_processed,
    'notifications_created', v_notifications_created,
    'processed_at', pg_catalog.now()
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.process_neighbourhood_help_operations(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_neighbourhood_help_operations(integer) TO service_role;

SELECT cron.unschedule(jobid)
  FROM cron.job
 WHERE jobname = 'neighbourhood-help-operations-every-minute';

SELECT cron.schedule(
  'neighbourhood-help-operations-every-minute',
  '* * * * *',
  'SELECT public.process_neighbourhood_help_operations(100);'
);
