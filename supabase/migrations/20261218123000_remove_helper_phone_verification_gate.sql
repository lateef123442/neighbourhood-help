begin;

-- Helper approval is based on the admin's review of the NIN-card image.
-- Phone/WhatsApp details remain applicant contact details; they are not an
-- independent verification or matching prerequisite.
CREATE OR REPLACE FUNCTION public.accept_negotiated_price_offer(p_actor_id uuid, p_request_offer_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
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
  IF p_actor_id IS NULL OR p_request_offer_id IS NULL THEN RAISE EXCEPTION 'INVALID_PRICE_ACCEPTANCE'; END IF;
  SELECT * INTO v_offer FROM public.request_offers WHERE id = p_request_offer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_OFFER_NOT_FOUND'; END IF;
  SELECT * INTO v_request FROM public.service_requests WHERE id = v_offer.request_id FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'matching'::public.request_status
     OR v_request.payment_state <> 'unpaid' THEN RAISE EXCEPTION 'PRICE_NEGOTIATION_CLOSED'; END IF;
  IF v_offer.status <> 'offered'::public.offer_status OR v_offer.expires_at <= now() THEN
    RAISE EXCEPTION 'REQUEST_OFFER_EXPIRED';
  END IF;
  SELECT * INTO v_user FROM public.users
   WHERE id = p_actor_id AND status = 'active'::public.account_status
     AND deleted_at IS NULL AND email_verified_at IS NOT NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VERIFIED_ACCOUNT_REQUIRED'; END IF;

  IF p_actor_id = v_request.customer_id
     AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=p_actor_id AND r.role='customer'::public.app_role) THEN
    v_actor_role := 'customer';
  ELSIF p_actor_id = v_offer.helper_id
     AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=p_actor_id AND r.role='helper'::public.app_role)
     AND EXISTS (SELECT 1 FROM public.helper_profiles hp WHERE hp.user_id=p_actor_id
       AND hp.approval_state='approved'::public.helper_approval_state
       AND exists (
         select 1 from public.helper_private_identity pi
         where pi.user_id=hp.user_id and pi.manual_nin_status='verified'
       )) THEN
    v_actor_role := 'helper';
  ELSE RAISE EXCEPTION 'PRICE_ACCEPTANCE_ACCESS_DENIED'; END IF;

  SELECT * INTO v_latest FROM public.request_price_proposals
   WHERE request_offer_id=p_request_offer_id ORDER BY round_no DESC LIMIT 1 FOR UPDATE;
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
  IF v_amount < 10000 OR v_amount > 100000000000 THEN RAISE EXCEPTION 'INVALID_AGREED_PRICE'; END IF;

  -- Create and approve a request-scoped quote; approval creates the immutable
  -- service_pricing version consumed by the existing post-completion checkout.
  INSERT INTO public.service_quotes(
    request_id,customer_id,created_by,scope_description,labour_minor,
    materials_minor,transport_minor,platform_fee_minor,total_minor,currency,status
  ) VALUES (
    v_request.id,v_request.customer_id,p_actor_id,
    left(coalesce(nullif(trim(v_request.description),''),v_request.task_title),500),
    v_amount,0,0,0,v_amount,v_currency,'pending_customer_approval'
  ) RETURNING id INTO v_quote_id;

  v_quote_result := public.customer_respond_service_quote(v_request.customer_id,v_quote_id,'approved');
  IF coalesce(v_quote_result->>'status','') <> 'approved'
     OR nullif(v_quote_result->>'pricing_id','') IS NULL THEN
    RAISE EXCEPTION 'PRICE_LOCK_FAILED';
  END IF;

  UPDATE public.service_requests
     SET agreed_price_minor=v_amount,agreed_currency=v_currency,price_agreed_at=now(),updated_at=now()
   WHERE id=v_request.id;

  -- The assignment insert is protected by a trigger requiring the price lock.
  v_assignment_result := public.respond_to_helper_offer(v_offer.helper_id,v_offer.id,true);
  IF coalesce((v_assignment_result->>'success')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'HELPER_ASSIGNMENT_FAILED';
  END IF;

  IF v_latest.id IS NOT NULL THEN
    UPDATE public.request_price_proposals SET status='accepted'
     WHERE id=v_latest.id AND status='pending';
  END IF;
  UPDATE public.request_price_proposals SET status='rejected'
   WHERE request_id=v_request.id AND status='pending'
     AND (v_latest.id IS NULL OR id<>v_latest.id);

  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code,metadata)
  VALUES (p_actor_id,'request.price_agreed','service_request',v_request.id,
    'customer_helper_price_agreement',jsonb_build_object('amount_minor',v_amount,'currency',btrim(v_currency::text),
      'request_offer_id',v_offer.id,'quote_id',v_quote_id));

  RETURN jsonb_build_object('success',true,'requestId',v_request.id,
    'assignmentId',v_assignment_result->>'assignmentId','agreedPriceMinor',v_amount,
    'currency',btrim(v_currency::text),'pricingId',v_quote_result->>'pricing_id');
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_helper_work(p_helper_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user public.users%ROWTYPE;
  v_profile public.helper_profiles%ROWTYPE;
  v_offers jsonb;
  v_jobs jsonb;
BEGIN
  IF p_helper_id IS NULL THEN RAISE EXCEPTION 'HELPER_AUTH_REQUIRED'; END IF;
  SELECT * INTO v_user FROM public.users AS u
   WHERE u.id = p_helper_id AND u.deleted_at IS NULL FOR SHARE;
  IF NOT FOUND OR v_user.status <> 'active'::public.account_status OR v_user.email_verified_at IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.user_roles AS ur WHERE ur.user_id = p_helper_id AND ur.role = 'helper'::public.app_role)
  THEN RAISE EXCEPTION 'HELPER_ACCESS_REQUIRED'; END IF;

  SELECT * INTO v_profile FROM public.helper_profiles WHERE user_id = p_helper_id FOR SHARE;
  IF NOT FOUND OR v_profile.approval_state <> 'approved'::public.helper_approval_state
     OR not exists (
       select 1 from public.helper_private_identity pi
       where pi.user_id=p_helper_id and pi.manual_nin_status='verified'
     )
  THEN RAISE EXCEPTION 'HELPER_NOT_VERIFIED'; END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(q.item ORDER BY q.offered_at DESC), '[]'::jsonb)
    INTO v_offers
    FROM (
      SELECT ro.offered_at,
        pg_catalog.jsonb_build_object(
          'offer_id', ro.id,
          'request_id', sr.id,
          'service_id', sr.service_id,
          'service_name', s.name,
          'area', a.name,
          'task_title', sr.task_title,
          'description', sr.description,
          'preferred_window', sr.preferred_window,
          'scheduled_at', sr.scheduled_at,
          'offered_at', ro.offered_at,
          'expires_at', ro.expires_at
        ) AS item
      FROM public.request_offers AS ro
      JOIN public.service_requests AS sr ON sr.id = ro.request_id
      JOIN public.services AS s ON s.id = sr.service_id
      JOIN public.areas AS a ON a.id = sr.area_id
      WHERE ro.helper_id = p_helper_id
        AND ro.status = 'offered'::public.offer_status
        AND ro.expires_at > pg_catalog.now()
        AND sr.status = 'matching'::public.request_status
      ORDER BY ro.offered_at DESC
      LIMIT 100
    ) AS q;

  SELECT COALESCE(pg_catalog.jsonb_agg(q.item ORDER BY q.assigned_at DESC), '[]'::jsonb)
    INTO v_jobs
    FROM (
      SELECT ass.assigned_at,
        pg_catalog.jsonb_build_object(
          'assignment_id', ass.id,
          'request_id', sr.id,
          'status', sr.status::text,
          'service_id', sr.service_id,
          'service_name', s.name,
          'area', ar.name,
          'task_title', sr.task_title,
          'description', sr.description,
          'address_snapshot', sr.address_snapshot,
          'preferred_window', sr.preferred_window,
          'scheduled_at', sr.scheduled_at,
          'assigned_at', ass.assigned_at,
          'customer_name', COALESCE(cp.display_name, 'Customer'),
          'customer_phone', cu.phone_e164
        ) AS item
      FROM public.assignments AS ass
      JOIN public.service_requests AS sr ON sr.id = ass.request_id
      JOIN public.services AS s ON s.id = sr.service_id
      JOIN public.areas AS ar ON ar.id = sr.area_id
      LEFT JOIN public.customer_profiles AS cp ON cp.user_id = sr.customer_id
      LEFT JOIN public.users AS cu ON cu.id = sr.customer_id AND cu.deleted_at IS NULL
      WHERE ass.helper_id = p_helper_id
        AND ass.status NOT IN ('completed'::public.assignment_status, 'cancelled'::public.assignment_status)
      ORDER BY ass.assigned_at DESC
      LIMIT 100
    ) AS q;

  RETURN pg_catalog.jsonb_build_object(
    'availability_state', v_profile.availability_state,
    'offers', v_offers,
    'jobs', v_jobs,
    'generated_at', pg_catalog.now()
  );
END;
$function$;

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
     OR not exists (
       select 1 from public.helper_private_identity pi
       where pi.user_id=p_helper_id and pi.manual_nin_status='verified'
     )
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

CREATE OR REPLACE FUNCTION public.set_helper_availability(p_helper_id uuid, p_available boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user public.users%ROWTYPE;
  v_profile public.helper_profiles%ROWTYPE;
  v_active_jobs integer;
  v_next_state text;
BEGIN
  IF p_helper_id IS NULL OR p_available IS NULL THEN RAISE EXCEPTION 'INVALID_AVAILABILITY_INPUT'; END IF;
  SELECT * INTO v_user FROM public.users WHERE id=p_helper_id AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND OR v_user.status <> 'active'::public.account_status OR v_user.email_verified_at IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=p_helper_id AND role='helper'::public.app_role)
  THEN RAISE EXCEPTION 'HELPER_ACCESS_REQUIRED'; END IF;
  SELECT * INTO v_profile FROM public.helper_profiles WHERE user_id=p_helper_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'HELPER_PROFILE_NOT_FOUND'; END IF;
  IF p_available THEN
    IF v_profile.approval_state <> 'approved'::public.helper_approval_state
       OR not exists (
       select 1 from public.helper_private_identity pi
       where pi.user_id=p_helper_id and pi.manual_nin_status='verified'
     )
    THEN RAISE EXCEPTION 'HELPER_NOT_VERIFIED'; END IF;
    SELECT count(*)::integer INTO v_active_jobs FROM public.assignments
     WHERE helper_id=p_helper_id AND status NOT IN ('completed'::public.assignment_status,'cancelled'::public.assignment_status);
    IF v_active_jobs >= v_profile.capacity_limit THEN RAISE EXCEPTION 'HELPER_CAPACITY_REACHED'; END IF;
    v_next_state := 'online';
  ELSE
    v_next_state := 'offline';
  END IF;
  UPDATE public.helper_profiles SET availability_state=v_next_state,updated_at=pg_catalog.now() WHERE user_id=p_helper_id;
  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code)
  VALUES(p_helper_id,'helper.availability_changed','helper_profile',p_helper_id,v_next_state);
  INSERT INTO public.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  VALUES('helper.availability_changed','helper_profile',p_helper_id,pg_catalog.jsonb_build_object('helperId',p_helper_id,'availabilityState',v_next_state));
  RETURN pg_catalog.jsonb_build_object('availability_state',v_next_state);
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_helper_availability(p_helper_id uuid, p_available boolean, p_latitude double precision DEFAULT NULL::double precision, p_longitude double precision DEFAULT NULL::double precision)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user public.users%ROWTYPE;
  v_profile public.helper_profiles%ROWTYPE;
  v_active_jobs integer;
  v_state text;
BEGIN
  IF p_helper_id IS NULL OR p_available IS NULL THEN RAISE EXCEPTION 'INVALID_AVAILABILITY_INPUT'; END IF;
  SELECT * INTO v_user FROM public.users
   WHERE id = p_helper_id AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND OR v_user.status <> 'active'::public.account_status OR v_user.email_verified_at IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_helper_id AND role = 'helper'::public.app_role)
  THEN RAISE EXCEPTION 'HELPER_ACCESS_REQUIRED'; END IF;

  SELECT * INTO v_profile FROM public.helper_profiles WHERE user_id = p_helper_id FOR UPDATE;
  IF NOT FOUND OR v_profile.approval_state <> 'approved'::public.helper_approval_state
     OR not exists (
       select 1 from public.helper_private_identity pi
       where pi.user_id=p_helper_id and pi.manual_nin_status='verified'
     )
  THEN RAISE EXCEPTION 'HELPER_NOT_VERIFIED'; END IF;

  IF NOT p_available THEN
    UPDATE public.helper_profiles
       SET availability_state = 'offline',
           location_latitude = NULL,
           location_longitude = NULL,
           location_updated_at = NULL,
           updated_at = pg_catalog.now()
     WHERE user_id = p_helper_id;
    v_state := 'offline';
  ELSE
    IF p_latitude IS NULL OR p_longitude IS NULL
       OR p_latitude < -90 OR p_latitude > 90
       OR p_longitude < -180 OR p_longitude > 180
    THEN RAISE EXCEPTION 'HELPER_LOCATION_REQUIRED'; END IF;

    SELECT pg_catalog.count(*)::integer INTO v_active_jobs
      FROM public.assignments
     WHERE helper_id = p_helper_id
       AND status NOT IN ('completed'::public.assignment_status, 'cancelled'::public.assignment_status);
    v_state := CASE WHEN v_active_jobs >= v_profile.capacity_limit THEN 'busy' ELSE 'online' END;
    UPDATE public.helper_profiles
       SET availability_state = v_state,
           location_latitude = p_latitude,
           location_longitude = p_longitude,
           location_updated_at = pg_catalog.now(),
           updated_at = pg_catalog.now()
     WHERE user_id = p_helper_id;
  END IF;

  INSERT INTO public.audit_events(actor_id, action, resource_type, resource_id, reason_code)
  VALUES (p_helper_id, 'helper.availability_updated', 'helper_profile', p_helper_id, v_state);
  RETURN pg_catalog.jsonb_build_object('availability_state', v_state, 'service_radius_km', v_profile.service_radius_km);
END;
$function$;

CREATE OR REPLACE FUNCTION public.submit_request_price_counteroffer(p_actor_id uuid, p_request_offer_id uuid, p_amount_minor bigint, p_message text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_offer public.request_offers%ROWTYPE;
  v_request public.service_requests%ROWTYPE;
  v_user public.users%ROWTYPE;
  v_actor_role text;
  v_latest public.request_price_proposals%ROWTYPE;
  v_round integer;
  v_proposal public.request_price_proposals%ROWTYPE;
BEGIN
  IF p_actor_id IS NULL OR p_request_offer_id IS NULL
     OR p_amount_minor IS NULL OR p_amount_minor < 10000 OR p_amount_minor > 100000000000
     OR coalesce(char_length(trim(p_message)),0) > 240 THEN
    RAISE EXCEPTION 'INVALID_PRICE_PROPOSAL';
  END IF;

  SELECT * INTO v_offer FROM public.request_offers
   WHERE id = p_request_offer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_OFFER_NOT_FOUND'; END IF;
  SELECT * INTO v_request FROM public.service_requests
   WHERE id = v_offer.request_id FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'matching'::public.request_status
     OR v_request.payment_state <> 'unpaid' THEN
    RAISE EXCEPTION 'PRICE_NEGOTIATION_CLOSED';
  END IF;
  IF v_offer.status <> 'offered'::public.offer_status OR v_offer.expires_at <= now() THEN
    RAISE EXCEPTION 'REQUEST_OFFER_EXPIRED';
  END IF;

  SELECT * INTO v_user FROM public.users
   WHERE id = p_actor_id AND status = 'active'::public.account_status AND deleted_at IS NULL
     AND email_verified_at IS NOT NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VERIFIED_ACCOUNT_REQUIRED'; END IF;

  IF p_actor_id = v_request.customer_id
     AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p_actor_id AND r.role = 'customer'::public.app_role) THEN
    v_actor_role := 'customer';
  ELSIF p_actor_id = v_offer.helper_id
     AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p_actor_id AND r.role = 'helper'::public.app_role)
     AND EXISTS (SELECT 1 FROM public.helper_profiles hp WHERE hp.user_id = p_actor_id
       AND hp.approval_state = 'approved'::public.helper_approval_state
       AND exists (
         select 1 from public.helper_private_identity pi
         where pi.user_id=hp.user_id and pi.manual_nin_status='verified'
       )) THEN
    v_actor_role := 'helper';
  ELSE
    RAISE EXCEPTION 'PRICE_PROPOSAL_ACCESS_DENIED';
  END IF;

  SELECT * INTO v_latest FROM public.request_price_proposals
   WHERE request_offer_id = p_request_offer_id ORDER BY round_no DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    IF v_actor_role = 'customer' THEN RAISE EXCEPTION 'CUSTOMER_BUDGET_ALREADY_SUBMITTED'; END IF;
    v_round := 1;
  ELSE
    IF v_latest.status <> 'pending' OR v_latest.sender_role = v_actor_role THEN
      RAISE EXCEPTION 'WAITING_FOR_OTHER_SIDE';
    END IF;
    v_round := v_latest.round_no + 1;
    IF v_round > 20 THEN RAISE EXCEPTION 'NEGOTIATION_ROUND_LIMIT'; END IF;
    UPDATE public.request_price_proposals SET status = 'countered'
     WHERE id = v_latest.id AND status = 'pending';
  END IF;

  INSERT INTO public.request_price_proposals(
    request_id,request_offer_id,helper_id,sender_id,sender_role,round_no,
    amount_minor,currency,message,status
  ) VALUES (
    v_request.id,v_offer.id,v_offer.helper_id,p_actor_id,v_actor_role,v_round,
    p_amount_minor,'NGN',coalesce(trim(p_message),''),'pending'
  ) RETURNING * INTO v_proposal;

  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code,metadata)
  VALUES (p_actor_id,'request.price_counteroffered','service_request',v_request.id,
    'negotiated_price_proposal',jsonb_build_object('request_offer_id',v_offer.id,'proposal_id',v_proposal.id,
      'sender_role',v_actor_role,'round_no',v_round,'amount_minor',p_amount_minor));

  RETURN jsonb_build_object('id',v_proposal.id,'request_id',v_proposal.request_id,
    'request_offer_id',v_proposal.request_offer_id,'round_no',v_proposal.round_no,
    'sender_role',v_proposal.sender_role,'amount_minor',v_proposal.amount_minor,
    'currency',btrim(v_proposal.currency::text),'message',v_proposal.message,
    'status',v_proposal.status,'created_at',v_proposal.created_at);
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_helper_location_heartbeat(p_helper_id uuid, p_latitude double precision, p_longitude double precision)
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
     OR not exists (
       select 1 from public.helper_private_identity pi
       where pi.user_id=p_helper_id and pi.manual_nin_status='verified'
     ) THEN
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

CREATE OR REPLACE FUNCTION public.record_helper_application_decision_pre_nin_image_gate(p_reviewer_id uuid, p_application_id uuid, p_decision text, p_reason_code text, p_notes_reference text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_reviewer public.users%rowtype;
  v_application public.helper_applications%rowtype;
  v_identity public.helper_private_identity%rowtype;
begin
  if p_reviewer_id is null or p_application_id is null
     or p_decision not in ('approved','rejected','more_information_required')
     or p_reason_code is null or p_reason_code !~ '^[a-z][a-z0-9_]{1,63}$'
     or (p_notes_reference is not null and pg_catalog.length(p_notes_reference)>200)
  then raise exception 'INVALID_REVIEW_DECISION'; end if;

  select u.* into v_reviewer from public.users u
   where u.id=p_reviewer_id and u.deleted_at is null for share;
  if not found or v_reviewer.status <> 'active'::public.account_status or v_reviewer.email_verified_at is null
     or not exists (
       select 1 from public.user_roles ur where ur.user_id=p_reviewer_id
        and ur.role in ('verification_reviewer'::public.app_role,'operations_admin'::public.app_role)
     )
  then raise exception 'REVIEWER_ACCESS_REQUIRED'; end if;

  select ha.* into v_application from public.helper_applications ha
   where ha.id=p_application_id for update;
  if not found then raise exception 'APPLICATION_NOT_FOUND'; end if;
  if v_application.status not in (
    'submitted'::public.helper_application_status,
    'under_review'::public.helper_application_status,
    'more_information_required'::public.helper_application_status,
    'appeal_requested'::public.helper_application_status
  ) then raise exception 'APPLICATION_NOT_REVIEWABLE'; end if;

  if p_decision='approved' and not exists (
    select 1 from public.verification_evidence ve
     where ve.application_id=v_application.id
       and ve.kind='identity_front' and ve.deleted_at is null
       and ve.scan_state in ('not_required','clean')
       and ve.review_state <> 'rejected'
  ) then
    raise exception 'NIN_DOCUMENT_REQUIRED';
  end if;

  update public.helper_applications
     set status=p_decision::public.helper_application_status,
         reviewed_by=p_reviewer_id,reviewed_at=pg_catalog.now(),
         decision_reason_code=p_reason_code,updated_at=pg_catalog.now()
   where id=v_application.id returning * into v_application;

  insert into public.verification_reviews(application_id,reviewer_id,decision,reason_code,notes_reference)
  values (v_application.id,p_reviewer_id,p_decision,p_reason_code,p_notes_reference);

  if p_decision='approved' then
    update public.helper_private_identity
       set manual_nin_status='verified',reviewed_by=p_reviewer_id,reviewed_at=pg_catalog.now(),
           nin_ciphertext=null,nin_last4=null,updated_at=pg_catalog.now()
     where application_id=v_application.id;

    update public.verification_evidence
       set review_state='accepted'
     where application_id=v_application.id and kind in ('identity_front','identity_back') and deleted_at is null;

    update public.helper_profiles
       set approval_state='approved'::public.helper_approval_state,
           photo_check_state='not_submitted'::public.photo_check_state,
           availability_state='offline',updated_at=pg_catalog.now()
     where user_id=v_application.user_id;

    insert into public.helper_services(helper_id,service_id,approval_state)
    select v_application.user_id,hasv.service_id,'approved'
    from public.helper_application_services hasv where hasv.application_id=v_application.id
    on conflict (helper_id,service_id) do update set approval_state='approved';

    insert into public.helper_areas(helper_id,area_id,approval_state)
    select v_application.user_id,haav.area_id,'approved'
    from public.helper_application_areas haav where haav.application_id=v_application.id
    on conflict (helper_id,area_id) do update set approval_state='approved';
  elsif p_decision='rejected' then
    update public.helper_private_identity
       set manual_nin_status='rejected',reviewed_by=p_reviewer_id,reviewed_at=pg_catalog.now(),
           phone_verified_at=null,nin_ciphertext=null,nin_last4=null,updated_at=pg_catalog.now()
     where application_id=v_application.id;
    update public.verification_evidence
       set review_state='rejected'
     where application_id=v_application.id and kind in ('identity_front','identity_back') and deleted_at is null;
    update public.helper_profiles
       set approval_state='rejected'::public.helper_approval_state,
           availability_state='offline',updated_at=pg_catalog.now()
     where user_id=v_application.user_id;
    update public.helper_services set approval_state='rejected' where helper_id=v_application.user_id;
    update public.helper_areas set approval_state='rejected' where helper_id=v_application.user_id;
  else
    update public.helper_profiles
       set approval_state='pending'::public.helper_approval_state,
           availability_state='offline',updated_at=pg_catalog.now()
     where user_id=v_application.user_id;
    update public.helper_services set approval_state='pending' where helper_id=v_application.user_id;
    update public.helper_areas set approval_state='pending' where helper_id=v_application.user_id;
  end if;

  insert into public.audit_events(actor_id,action,resource_type,resource_id,reason_code)
  values (p_reviewer_id,'helper_application.decision_recorded','helper_application',v_application.id,p_reason_code);

  insert into public.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  values (
    'helper_application.decision_recorded','helper_application',v_application.id,
    pg_catalog.jsonb_build_object('applicationId',v_application.id,'applicantId',v_application.user_id,'decision',p_decision,'reasonCode',p_reason_code)
  );

  return pg_catalog.jsonb_build_object(
    'id',v_application.id,'status',v_application.status::text,
    'reviewed_at',v_application.reviewed_at,'decision_reason_code',v_application.decision_reason_code
  );
end;
$function$;

-- The retired separate contact-confirmation routine is no longer callable.
revoke all on function public.record_helper_contact_verification(uuid, uuid)
  from public, anon, authenticated, service_role;

comment on function public.record_helper_application_decision_pre_nin_image_gate(uuid, uuid, text, text, text) is
  'Audited helper application decision. The required private NIN-card front image must be uploaded and not rejected; the optional supporting image is included in the same decision. Phone verification is not a separate application or matching requirement.';

commit;
