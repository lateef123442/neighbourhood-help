-- Re-offer still-open requests to helpers who become available after the
-- original request match. Requests remain private to verified, nearby helpers;
-- accepted requests withdraw all competing offers in respond_to_helper_offer.

CREATE OR REPLACE FUNCTION public.process_neighbourhood_help_operations(p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit,100),1),500);
  v_expired integer := 0;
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
  v_send boolean;
BEGIN
  UPDATE public.request_offers SET status='expired'::public.offer_status,
    responded_at=COALESCE(responded_at,pg_catalog.now())
   WHERE status='offered'::public.offer_status AND expires_at <= pg_catalog.now();
  GET DIAGNOSTICS v_expired = ROW_COUNT;

  FOR v_request_id IN
    SELECT sr.id FROM public.service_requests sr
     WHERE sr.status='matching'::public.request_status
       AND sr.created_at >= pg_catalog.now()-interval '24 hours'
       AND COALESCE(sr.matching_checked_at,sr.created_at) <= pg_catalog.now()-interval '1 minute'
       -- Keep filling the offer pool as new eligible helpers come online. Existing
       -- offers remain valid; match_service_request_to_helpers skips helpers who
       -- already received an offer and only adds newly eligible nearby helpers.
       AND (SELECT count(*) FROM public.request_offers all_offers WHERE all_offers.request_id=sr.id)<15
     ORDER BY COALESCE(sr.matching_checked_at,sr.created_at),sr.created_at
     LIMIT v_limit FOR UPDATE OF sr SKIP LOCKED
  LOOP
    PERFORM public.match_service_request_to_helpers(v_request_id);
    v_requests_checked := v_requests_checked+1;
  END LOOP;

  FOR v_event IN
    SELECT * FROM public.outbox_events
     WHERE published_at IS NULL AND available_at <= pg_catalog.now() AND attempts < 10
     ORDER BY created_at LIMIT v_limit FOR UPDATE SKIP LOCKED
  LOOP
    v_recipients := ARRAY[]::uuid[];
    v_supported := true;

    IF v_event.event_type IN ('request.created','request.assigned','request.status_updated','request.completed') THEN
      SELECT COALESCE(pg_catalog.array_agg(DISTINCT recipient_id),ARRAY[]::uuid[]) INTO v_recipients
       FROM (
         SELECT sr.customer_id recipient_id FROM public.service_requests sr WHERE sr.id=v_event.aggregate_id
         UNION ALL
         SELECT ass.helper_id recipient_id FROM public.assignments ass WHERE ass.request_id=v_event.aggregate_id AND ass.status <> 'cancelled'::public.assignment_status
         UNION ALL
         SELECT (v_event.payload->>'helperId')::uuid recipient_id WHERE COALESCE(v_event.payload->>'helperId','') ~* '^[0-9a-f-]{36}$'
       ) recipients WHERE recipient_id IS NOT NULL;
    ELSIF v_event.event_type='request.offers_created' THEN
      SELECT COALESCE(pg_catalog.array_agg(DISTINCT ro.helper_id),ARRAY[]::uuid[]) INTO v_recipients
       FROM public.request_offers ro WHERE ro.request_id=v_event.aggregate_id AND ro.status='offered'::public.offer_status AND ro.expires_at>pg_catalog.now();
    ELSIF v_event.event_type='request.cancelled' THEN
      SELECT COALESCE(pg_catalog.array_agg(DISTINCT recipient_id),ARRAY[]::uuid[]) INTO v_recipients
       FROM (
         SELECT sr.customer_id recipient_id FROM public.service_requests sr WHERE sr.id=v_event.aggregate_id
         UNION ALL SELECT ass.helper_id recipient_id FROM public.assignments ass WHERE ass.request_id=v_event.aggregate_id
         UNION ALL SELECT ro.helper_id recipient_id FROM public.request_offers ro WHERE ro.request_id=v_event.aggregate_id AND ro.status='withdrawn'::public.offer_status
       ) recipients WHERE recipient_id IS NOT NULL;
    ELSIF v_event.event_type IN ('helper.offer_declined','request.offer_declined') THEN
      SELECT COALESCE(pg_catalog.array_agg(DISTINCT sr.customer_id),ARRAY[]::uuid[]) INTO v_recipients
       FROM public.service_requests sr WHERE sr.id=v_event.aggregate_id;
    ELSIF v_event.event_type IN ('helper_application.submitted','helper_application.decision_recorded','helper_evidence.scan_completed','helper_evidence.reviewed') THEN
      SELECT COALESCE(pg_catalog.array_agg(DISTINCT ha.user_id),ARRAY[]::uuid[]) INTO v_recipients
       FROM public.helper_applications ha WHERE ha.id=v_event.aggregate_id;
    ELSIF v_event.event_type='customer.review_submitted' THEN
      SELECT COALESCE(pg_catalog.array_agg(DISTINCT rv.helper_id),ARRAY[]::uuid[])
        INTO v_recipients
        FROM public.reviews rv
       WHERE rv.request_id=v_event.aggregate_id;
    ELSIF v_event.event_type='support.case_created' THEN
      SELECT COALESCE(pg_catalog.array_agg(DISTINCT recipient_id),ARRAY[]::uuid[])
        INTO v_recipients
        FROM (
          SELECT sc.customer_id AS recipient_id
            FROM public.support_cases sc WHERE sc.id=v_event.aggregate_id
          UNION ALL
          SELECT ur.user_id AS recipient_id
            FROM public.user_roles ur
           WHERE ur.role IN ('support_agent'::public.app_role,'operations_admin'::public.app_role)
        ) recipients WHERE recipient_id IS NOT NULL;
    ELSIF v_event.event_type='support.message_sent' THEN
      SELECT COALESCE(pg_catalog.array_agg(DISTINCT recipient_id),ARRAY[]::uuid[])
        INTO v_recipients
        FROM (
          SELECT sc.customer_id AS recipient_id
            FROM public.support_cases sc WHERE sc.id=v_event.aggregate_id
          UNION ALL
          SELECT sc.assigned_agent_id AS recipient_id
            FROM public.support_cases sc WHERE sc.id=v_event.aggregate_id
          UNION ALL
          SELECT ur.user_id AS recipient_id
            FROM public.user_roles ur
           WHERE ur.role IN ('support_agent'::public.app_role,'operations_admin'::public.app_role)
        ) recipients
       WHERE recipient_id IS NOT NULL
         AND recipient_id::text <> COALESCE(v_event.payload->>'authorId','');
    ELSIF v_event.event_type='helper.availability_changed' OR v_event.event_type='helper.phone_verified' THEN
      IF COALESCE(v_event.payload->>'helperId','') ~* '^[0-9a-f-]{36}$' THEN v_recipients := ARRAY[(v_event.payload->>'helperId')::uuid]; END IF;
    ELSIF v_event.event_type='routine.saved' OR v_event.event_type='routine.status_changed' THEN
      IF COALESCE(v_event.payload->>'customerId','') ~* '^[0-9a-f-]{36}$' THEN v_recipients := ARRAY[(v_event.payload->>'customerId')::uuid]; END IF;
    ELSE
      v_supported := false;
    END IF;

    IF NOT v_supported THEN
      UPDATE public.outbox_events SET attempts=attempts+1,available_at=pg_catalog.now()+interval '15 minutes',last_error_code='UNHANDLED_NOTIFICATION_EVENT' WHERE id=v_event.id;
      CONTINUE;
    END IF;

    v_payload := pg_catalog.jsonb_build_object('eventId',v_event.id,'eventType',v_event.event_type,'aggregateType',v_event.aggregate_type,'aggregateId',v_event.aggregate_id,'createdAt',v_event.created_at);
    FOREACH v_recipient IN ARRAY COALESCE(v_recipients,ARRAY[]::uuid[])
    LOOP
      v_send := true;
      IF v_event.event_type LIKE 'routine.%' THEN
        SELECT COALESCE(np.routine_reminders,true) INTO v_send
          FROM public.notification_preferences np WHERE np.user_id=v_recipient;
        v_send := COALESCE(v_send,true);
      ELSIF v_event.event_type LIKE 'request.%' OR v_event.event_type LIKE 'helper.offer%' THEN
        SELECT COALESCE(np.request_updates,true) INTO v_send
          FROM public.notification_preferences np WHERE np.user_id=v_recipient;
        v_send := COALESCE(v_send,true);
      END IF;

      IF v_send THEN
        INSERT INTO public.notifications(user_id,kind,payload_reference)
        SELECT v_recipient,v_event.event_type,v_payload
         WHERE NOT EXISTS(SELECT 1 FROM public.notifications existing WHERE existing.user_id=v_recipient AND existing.payload_reference->>'eventId'=v_event.id::text);
        GET DIAGNOSTICS v_inserted = ROW_COUNT;
        v_notifications_created := v_notifications_created+v_inserted;
      END IF;
    END LOOP;

    UPDATE public.outbox_events SET published_at=pg_catalog.now(),attempts=attempts+1,
      last_error_code=CASE WHEN COALESCE(pg_catalog.array_length(v_recipients,1),0)=0 THEN 'NO_NOTIFICATION_RECIPIENT' ELSE NULL END
     WHERE id=v_event.id;
    v_events_processed := v_events_processed+1;
  END LOOP;

  RETURN pg_catalog.jsonb_build_object('offers_expired',v_expired,'matching_requests_checked',v_requests_checked,
    'outbox_events_processed',v_events_processed,'notifications_created',v_notifications_created,'processed_at',pg_catalog.now());
END;
$function$

