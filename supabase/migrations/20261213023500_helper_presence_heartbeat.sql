CREATE OR REPLACE FUNCTION public.update_helper_location_heartbeat(
  p_helper_id uuid,
  p_latitude double precision,
  p_longitude double precision
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user public.users%ROWTYPE;
  v_profile public.helper_profiles%ROWTYPE;
BEGIN
  IF p_helper_id IS NULL OR p_latitude IS NULL OR p_longitude IS NULL
     OR p_latitude NOT BETWEEN -90 AND 90 OR p_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'INVALID_HELPER_LOCATION';
  END IF;

  SELECT * INTO v_user FROM public.users
   WHERE id=p_helper_id AND deleted_at IS NULL;
  IF NOT FOUND OR v_user.status <> 'active'::public.account_status
     OR v_user.email_verified_at IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=p_helper_id AND role='helper'::public.app_role) THEN
    RAISE EXCEPTION 'HELPER_ACCESS_REQUIRED';
  END IF;

  SELECT * INTO v_profile FROM public.helper_profiles WHERE user_id=p_helper_id FOR UPDATE;
  IF NOT FOUND OR v_profile.approval_state <> 'approved'::public.helper_approval_state
     OR v_profile.photo_check_state <> 'verified'::public.photo_check_state
     OR NOT v_profile.verified_phone THEN
    RAISE EXCEPTION 'HELPER_NOT_VERIFIED';
  END IF;
  IF v_profile.availability_state <> 'online' THEN
    RAISE EXCEPTION 'HELPER_NOT_ONLINE';
  END IF;

  -- Ignore excessively frequent GPS callbacks; normal mobile updates are at least 60s apart.
  IF v_profile.location_updated_at IS NOT NULL
     AND v_profile.location_updated_at > pg_catalog.now() - interval '30 seconds' THEN
    RETURN pg_catalog.jsonb_build_object(
      'accepted',false,'reason','rate_limited','location_updated_at',v_profile.location_updated_at
    );
  END IF;

  UPDATE public.helper_profiles
     SET location_latitude=p_latitude,
         location_longitude=p_longitude,
         location_updated_at=pg_catalog.now(),
         updated_at=pg_catalog.now()
   WHERE user_id=p_helper_id
   RETURNING * INTO v_profile;

  RETURN pg_catalog.jsonb_build_object(
    'accepted',true,'availability_state',v_profile.availability_state,
    'location_updated_at',v_profile.location_updated_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.update_helper_location_heartbeat(uuid,double precision,double precision) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.update_helper_location_heartbeat(uuid,double precision,double precision) TO service_role;

-- A helper who stops sending GPS while the app is backgrounded or closed must
-- not remain eligible for new nearby requests indefinitely.
DO $schedule$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.unschedule(jobid)
      FROM cron.job
     WHERE jobname='neighbourhood-help-expire-helper-presence';
    PERFORM cron.schedule(
      'neighbourhood-help-expire-helper-presence',
      '* * * * *',
      $job$
        UPDATE public.helper_profiles
           SET availability_state='offline',
               location_latitude=NULL,
               location_longitude=NULL,
               location_updated_at=NULL,
               updated_at=pg_catalog.now()
         WHERE availability_state='online'
           AND location_updated_at < pg_catalog.now() - interval '10 minutes'
      $job$
    );
  END IF;
END;
$schedule$;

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
       AND hp.photo_check_state = 'verified'::public.photo_check_state
       AND hp.verified_phone = true
       AND hp.availability_state = 'online'
       AND EXTRACT(DOW FROM (COALESCE(v_request.scheduled_at, pg_catalog.now()) AT TIME ZONE 'Africa/Lagos'))::smallint = ANY(hp.availability_days)
       AND (COALESCE(v_request.scheduled_at, pg_catalog.now()) AT TIME ZONE 'Africa/Lagos')::time >= hp.availability_start_time
       AND (COALESCE(v_request.scheduled_at, pg_catalog.now()) AT TIME ZONE 'Africa/Lagos')::time < hp.availability_end_time
       AND hp.location_latitude IS NOT NULL
       AND hp.location_longitude IS NOT NULL
       AND hp.location_updated_at IS NOT NULL
       AND hp.location_updated_at >= pg_catalog.now() - interval '10 minutes'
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

CREATE OR REPLACE FUNCTION public.respond_to_helper_offer(p_helper_id uuid, p_offer_id uuid, p_accept boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_offer public.request_offers%ROWTYPE;
  v_request public.service_requests%ROWTYPE;
  v_profile public.helper_profiles%ROWTYPE;
  v_user public.users%ROWTYPE;
  v_active_jobs integer;
  v_assignment_id uuid;
  v_distance_km double precision;
  v_scheduled_local timestamp without time zone;
BEGIN
  IF p_helper_id IS NULL OR p_offer_id IS NULL OR p_accept IS NULL THEN
    RAISE EXCEPTION 'INVALID_OFFER_RESPONSE';
  END IF;

  SELECT * INTO v_offer
    FROM public.request_offers
   WHERE id = p_offer_id AND helper_id = p_helper_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'OFFER_NOT_FOUND'; END IF;
  IF v_offer.status <> 'offered'::public.offer_status THEN RAISE EXCEPTION 'OFFER_NOT_AVAILABLE'; END IF;

  IF v_offer.expires_at <= pg_catalog.now() THEN
    UPDATE public.request_offers SET status = 'expired'::public.offer_status, responded_at = pg_catalog.now() WHERE id = v_offer.id;
    RETURN pg_catalog.jsonb_build_object('success', false, 'code', 'OFFER_EXPIRED');
  END IF;

  IF NOT p_accept THEN
    UPDATE public.request_offers SET status = 'declined'::public.offer_status, responded_at = pg_catalog.now() WHERE id = v_offer.id;
    INSERT INTO public.audit_events(actor_id, action, resource_type, resource_id, reason_code)
    VALUES (p_helper_id, 'helper.offer_declined', 'request_offer', v_offer.id, 'helper_declined');
    INSERT INTO public.outbox_events(event_type, aggregate_type, aggregate_id, payload)
    VALUES ('request.offer_declined', 'service_request', v_offer.request_id,
      pg_catalog.jsonb_build_object('requestId', v_offer.request_id, 'helperId', p_helper_id, 'offerId', v_offer.id));
    RETURN pg_catalog.jsonb_build_object('success', true, 'status', 'declined');
  END IF;

  SELECT * INTO v_request FROM public.service_requests WHERE id = v_offer.request_id FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'matching'::public.request_status THEN
    UPDATE public.request_offers SET status = 'withdrawn'::public.offer_status, responded_at = pg_catalog.now() WHERE id = v_offer.id;
    RETURN pg_catalog.jsonb_build_object('success', false, 'code', 'REQUEST_NO_LONGER_AVAILABLE');
  END IF;

  SELECT * INTO v_user FROM public.users
   WHERE id = p_helper_id AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND OR v_user.status <> 'active'::public.account_status OR v_user.email_verified_at IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_helper_id AND role = 'helper'::public.app_role)
  THEN RAISE EXCEPTION 'HELPER_ACCESS_REQUIRED'; END IF;

  SELECT * INTO v_profile FROM public.helper_profiles WHERE user_id = p_helper_id FOR UPDATE;
  IF NOT FOUND OR v_profile.approval_state <> 'approved'::public.helper_approval_state
     OR v_profile.photo_check_state <> 'verified'::public.photo_check_state
     OR NOT v_profile.verified_phone
     OR v_profile.availability_state <> 'online'
  THEN RAISE EXCEPTION 'HELPER_NOT_AVAILABLE'; END IF;

  v_scheduled_local := COALESCE(v_request.scheduled_at, pg_catalog.now()) AT TIME ZONE 'Africa/Lagos';
  IF NOT (EXTRACT(DOW FROM v_scheduled_local)::smallint = ANY(v_profile.availability_days))
     OR v_scheduled_local::time < v_profile.availability_start_time
     OR v_scheduled_local::time >= v_profile.availability_end_time
  THEN RAISE EXCEPTION 'HELPER_OUTSIDE_WORKING_HOURS'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.helper_services
     WHERE helper_id = p_helper_id AND service_id = v_request.service_id AND approval_state = 'approved'
  ) THEN RAISE EXCEPTION 'HELPER_COVERAGE_NOT_APPROVED'; END IF;

  IF v_request.customer_latitude IS NULL OR v_request.customer_longitude IS NULL
     OR v_request.location_updated_at IS NULL
     OR v_request.location_updated_at < pg_catalog.now() - interval '2 hours'
     OR v_profile.location_latitude IS NULL OR v_profile.location_longitude IS NULL
     OR v_profile.location_updated_at IS NULL
     OR v_profile.location_updated_at < pg_catalog.now() - interval '10 minutes'
  THEN RAISE EXCEPTION 'HELPER_LOCATION_STALE'; END IF;

  v_distance_km := 6371.0 * 2.0 * asin(
    least(1.0::double precision, sqrt(
      power(sin(radians(v_profile.location_latitude - v_request.customer_latitude) / 2.0), 2) +
      cos(radians(v_request.customer_latitude)) * cos(radians(v_profile.location_latitude)) *
      power(sin(radians(v_profile.location_longitude - v_request.customer_longitude) / 2.0), 2)
    ))
  );
  IF v_distance_km > v_profile.service_radius_km THEN RAISE EXCEPTION 'HELPER_NOT_NEARBY'; END IF;

  SELECT pg_catalog.count(*)::integer INTO v_active_jobs
    FROM public.assignments
   WHERE helper_id = p_helper_id
     AND status NOT IN ('completed'::public.assignment_status, 'cancelled'::public.assignment_status);
  IF v_active_jobs >= v_profile.capacity_limit THEN RAISE EXCEPTION 'HELPER_CAPACITY_REACHED'; END IF;

  UPDATE public.request_offers
     SET status = 'accepted'::public.offer_status, responded_at = pg_catalog.now()
   WHERE id = v_offer.id;

  UPDATE public.request_offers
     SET status = 'withdrawn'::public.offer_status, responded_at = pg_catalog.now()
   WHERE request_id = v_request.id AND id <> v_offer.id
     AND status = 'offered'::public.offer_status;

  INSERT INTO public.assignments(request_id, helper_id, accepted_offer_id, status)
  VALUES (v_request.id, p_helper_id, v_offer.id, 'assigned'::public.assignment_status)
  RETURNING id INTO v_assignment_id;

  UPDATE public.service_requests
     SET status = 'assigned'::public.request_status, updated_at = pg_catalog.now()
   WHERE id = v_request.id;

  INSERT INTO public.request_status_events(request_id, from_status, to_status, actor_id, reason_code)
  VALUES (v_request.id, 'matching'::public.request_status, 'assigned'::public.request_status, p_helper_id, 'helper_accepted_offer');

  INSERT INTO public.audit_events(actor_id, action, resource_type, resource_id, reason_code)
  VALUES (p_helper_id, 'helper.offer_accepted', 'service_request', v_request.id, 'helper_acceptance');

  INSERT INTO public.outbox_events(event_type, aggregate_type, aggregate_id, payload)
  VALUES ('request.assigned', 'service_request', v_request.id,
    pg_catalog.jsonb_build_object('requestId', v_request.id, 'helperId', p_helper_id, 'assignmentId', v_assignment_id));

  SELECT pg_catalog.count(*)::integer INTO v_active_jobs
    FROM public.assignments
   WHERE helper_id = p_helper_id
     AND status NOT IN ('completed'::public.assignment_status, 'cancelled'::public.assignment_status);
  IF v_active_jobs >= v_profile.capacity_limit THEN
    UPDATE public.helper_profiles SET availability_state = 'busy', updated_at = pg_catalog.now() WHERE user_id = p_helper_id;
  END IF;

  RETURN pg_catalog.jsonb_build_object('success', true, 'status', 'assigned', 'assignmentId', v_assignment_id, 'requestId', v_request.id);
END;
$function$;
