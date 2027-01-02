-- Keep already-issued offers actionable for the remainder of each request's 24-hour window.
UPDATE public.request_offers AS ro
   SET expires_at = LEAST(pg_catalog.now() + interval '24 hours', sr.created_at + interval '24 hours')
  FROM public.service_requests AS sr
 WHERE sr.id = ro.request_id
   AND sr.status = 'matching'::public.request_status
   AND ro.status = 'offered'::public.offer_status
   AND sr.created_at + interval '24 hours' > pg_catalog.now()
   AND ro.expires_at < LEAST(pg_catalog.now() + interval '24 hours', sr.created_at + interval '24 hours');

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

  IF v_request.customer_latitude IS NULL OR v_request.customer_longitude IS NULL
     OR v_request.location_updated_at IS NULL
     OR v_request.location_updated_at < pg_catalog.now() - interval '2 hours' THEN
    UPDATE public.service_requests SET matching_checked_at = pg_catalog.now() WHERE id = p_request_id;
    RETURN pg_catalog.jsonb_build_object('matched', 0, 'status', 'matching', 'reason', 'customer_location_required');
  END IF;

  FOR v_candidate IN
    SELECT hp.user_id, proximity.distance_km
      FROM public.helper_profiles AS hp
      JOIN public.users AS u ON u.id = hp.user_id
      JOIN public.user_roles AS ur ON ur.user_id = hp.user_id AND ur.role = 'helper'::public.app_role
      JOIN public.helper_services AS hs ON hs.helper_id = hp.user_id
       AND hs.service_id = v_request.service_id AND hs.approval_state = 'approved'
      CROSS JOIN LATERAL (SELECT (
      6371.0 * 2.0 * asin(
        least(1.0::double precision, sqrt(
          power(sin(radians(hp.location_latitude - v_request.customer_latitude) / 2.0), 2) +
          cos(radians(v_request.customer_latitude)) * cos(radians(hp.location_latitude)) *
          power(sin(radians(hp.location_longitude - v_request.customer_longitude) / 2.0), 2)
        ))
      )
    ) AS distance_km) AS proximity
     WHERE u.status = 'active'::public.account_status
       AND u.deleted_at IS NULL
       AND u.email_verified_at IS NOT NULL
       AND hp.approval_state = 'approved'::public.helper_approval_state
       AND exists (
         select 1 from public.helper_private_identity pi
         where pi.user_id=hp.user_id and pi.manual_nin_status='verified'
       )
       AND hp.availability_state = 'online'
       AND EXTRACT(DOW FROM (COALESCE(v_request.scheduled_at, pg_catalog.now()) AT TIME ZONE 'Africa/Lagos'))::smallint = ANY(hp.availability_days)
       AND (COALESCE(v_request.scheduled_at, pg_catalog.now()) AT TIME ZONE 'Africa/Lagos')::time >= hp.availability_start_time
       AND (COALESCE(v_request.scheduled_at, pg_catalog.now()) AT TIME ZONE 'Africa/Lagos')::time < hp.availability_end_time
       AND hp.location_latitude IS NOT NULL
       AND hp.location_longitude IS NOT NULL
       AND hp.location_updated_at IS NOT NULL
       AND hp.location_updated_at >= pg_catalog.now() - interval '24 hours'
       AND proximity.distance_km <= hp.service_radius_km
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
     ORDER BY proximity.distance_km ASC, hp.rating_average DESC, hp.rating_count DESC, hp.completed_jobs DESC, hp.created_at ASC
     LIMIT 5
     FOR UPDATE OF hp SKIP LOCKED
  LOOP
    INSERT INTO public.request_offers(request_id, helper_id, status, offered_at, expires_at)
    VALUES (p_request_id, v_candidate.user_id, 'offered'::public.offer_status, pg_catalog.now(), LEAST(pg_catalog.now() + interval '24 hours', v_request.created_at + interval '24 hours'))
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
$function$


CREATE OR REPLACE FUNCTION public.dispatch_expo_push_for_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_title text;
  v_body text;
  v_messages jsonb;
BEGIN
  IF NEW.kind = 'request.created' THEN
    v_title := 'Request received';
    v_body := 'We have received your service request.';
  ELSIF NEW.kind = 'request.offers_created' THEN
    v_title := 'New nearby request';
    v_body := 'A new service request is available in your area.';
  ELSIF NEW.kind = 'request.assigned' THEN
    v_title := 'Helper assigned';
    v_body := 'A helper has been assigned to your service request.';
  ELSIF NEW.kind = 'request.status_updated' THEN
    v_title := 'Service update';
    v_body := 'There is an update on your service request.';
  ELSIF NEW.kind = 'request.completed' THEN
    v_title := 'Service completed';
    v_body := 'Your service has been marked as completed.';
  ELSIF NEW.kind = 'request.cancelled' THEN
    v_title := 'Request cancelled';
    v_body := 'A service request has been cancelled.';
  ELSIF NEW.kind = 'chat.message_received' THEN
    v_title := 'New chat message';
    v_body := 'You have a new message about your service request.';
  ELSIF NEW.kind = 'customer.review_submitted' THEN
    v_title := 'New customer review';
    v_body := 'A customer has submitted a review.';
  ELSIF NEW.kind LIKE 'helper_application.%' THEN
    v_title := 'Helper application update';
    v_body := 'There is an update on your helper application.';
  ELSIF NEW.kind LIKE 'support.%' THEN
    v_title := 'Support update';
    v_body := 'There is an update to your support conversation.';
  ELSIF NEW.kind LIKE 'routine.%' THEN
    v_title := 'Routine reminder';
    v_body := 'You have an update about a saved service routine.';
  ELSE
    v_title := 'Neighbourhood Help';
    v_body := 'You have a new update in Neighbourhood Help.';
  END IF;

  SELECT pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'to',t.expo_push_token,
      'title',v_title,
      'body',v_body,
      'sound','default',
      'priority','high',
      'ttl',86400,
      'channelId','service-updates',
      'data',pg_catalog.jsonb_build_object(
        'notificationId',NEW.id,
        'kind',NEW.kind,
        'requestId',COALESCE(NEW.payload_reference->>'requestId',NEW.payload_reference->>'aggregateId'),
        'chatId',NEW.payload_reference->>'chatId',
        'messageId',NEW.payload_reference->>'messageId'
      )
    )
    ORDER BY t.last_seen_at DESC
  )
  INTO v_messages
  FROM (
    SELECT expo_push_token,last_seen_at
      FROM public.device_push_tokens
     WHERE user_id=NEW.user_id AND disabled_at IS NULL
     ORDER BY last_seen_at DESC
     LIMIT 100
  ) t;

  IF v_messages IS NOT NULL AND pg_catalog.jsonb_array_length(v_messages) > 0 THEN
    -- pg_net queues the HTTP call asynchronously; failure must not roll back
    -- the in-app notification already being inserted.
    PERFORM net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := v_messages,
      headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,
      timeout_milliseconds := 5000
    );
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Expo push dispatch failed for notification %, SQLSTATE %',NEW.id,SQLSTATE;
  RETURN NEW;
END;
$function$

