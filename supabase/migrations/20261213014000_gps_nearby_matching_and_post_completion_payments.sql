BEGIN;

ALTER TABLE public.service_requests
  ADD COLUMN IF NOT EXISTS customer_latitude double precision,
  ADD COLUMN IF NOT EXISTS customer_longitude double precision,
  ADD COLUMN IF NOT EXISTS location_updated_at timestamptz;

ALTER TABLE public.helper_profiles
  ADD COLUMN IF NOT EXISTS location_latitude double precision,
  ADD COLUMN IF NOT EXISTS location_longitude double precision,
  ADD COLUMN IF NOT EXISTS location_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS service_radius_km numeric(5,2) NOT NULL DEFAULT 10;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='service_requests_customer_latitude_range') THEN
    ALTER TABLE public.service_requests ADD CONSTRAINT service_requests_customer_latitude_range
      CHECK (customer_latitude IS NULL OR customer_latitude BETWEEN -90 AND 90);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='service_requests_customer_longitude_range') THEN
    ALTER TABLE public.service_requests ADD CONSTRAINT service_requests_customer_longitude_range
      CHECK (customer_longitude IS NULL OR customer_longitude BETWEEN -180 AND 180);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='helper_profiles_location_latitude_range') THEN
    ALTER TABLE public.helper_profiles ADD CONSTRAINT helper_profiles_location_latitude_range
      CHECK (location_latitude IS NULL OR location_latitude BETWEEN -90 AND 90);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='helper_profiles_location_longitude_range') THEN
    ALTER TABLE public.helper_profiles ADD CONSTRAINT helper_profiles_location_longitude_range
      CHECK (location_longitude IS NULL OR location_longitude BETWEEN -180 AND 180);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='helper_profiles_service_radius_range') THEN
    ALTER TABLE public.helper_profiles ADD CONSTRAINT helper_profiles_service_radius_range
      CHECK (service_radius_km BETWEEN 1 AND 50);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS helper_profiles_nearby_match_idx
  ON public.helper_profiles (availability_state, location_updated_at)
  WHERE location_latitude IS NOT NULL AND location_longitude IS NOT NULL;

CREATE OR REPLACE FUNCTION public.set_helper_availability(
  p_helper_id uuid,
  p_available boolean,
  p_latitude double precision DEFAULT NULL,
  p_longitude double precision DEFAULT NULL
)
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
     OR v_profile.photo_check_state <> 'verified'::public.photo_check_state
     OR NOT v_profile.verified_phone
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

REVOKE ALL ON FUNCTION public.set_helper_availability(uuid,boolean,double precision,double precision) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_helper_availability(uuid,boolean,double precision,double precision) TO service_role;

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
       AND hp.location_latitude IS NOT NULL
       AND hp.location_longitude IS NOT NULL
       AND hp.location_updated_at IS NOT NULL
       AND hp.location_updated_at >= pg_catalog.now() - interval '2 hours'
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

  IF NOT EXISTS (
    SELECT 1 FROM public.helper_services
     WHERE helper_id = p_helper_id AND service_id = v_request.service_id AND approval_state = 'approved'
  ) THEN RAISE EXCEPTION 'HELPER_COVERAGE_NOT_APPROVED'; END IF;

  IF v_request.customer_latitude IS NULL OR v_request.customer_longitude IS NULL
     OR v_request.location_updated_at IS NULL
     OR v_request.location_updated_at < pg_catalog.now() - interval '2 hours'
     OR v_profile.location_latitude IS NULL OR v_profile.location_longitude IS NULL
     OR v_profile.location_updated_at IS NULL
     OR v_profile.location_updated_at < pg_catalog.now() - interval '2 hours'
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
     OR v_profile.photo_check_state <> 'verified'::public.photo_check_state
     OR NOT v_profile.verified_phone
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


CREATE OR REPLACE FUNCTION public.create_paystack_payment_intent(p_customer_id uuid, p_request_id uuid, p_service_pricing_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_request public.service_requests%ROWTYPE;
  v_user public.users%ROWTYPE;
  v_price public.service_pricing%ROWTYPE;
  v_intent public.payment_intents%ROWTYPE;
  v_recovery boolean := false;
BEGIN
  IF p_customer_id IS NULL OR p_request_id IS NULL OR p_service_pricing_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_INPUT';
  END IF;

  -- Serializes all attempts for this request, including rapid duplicate taps.
  SELECT * INTO v_request
    FROM public.service_requests
   WHERE id=p_request_id AND customer_id=p_customer_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_REQUEST_NOT_FOUND'; END IF;
  IF v_request.payment_state='paid' THEN RAISE EXCEPTION 'REQUEST_ALREADY_PAID'; END IF;
  IF v_request.payment_state <> 'unpaid' OR v_request.status <> 'completed'::public.request_status THEN
    RAISE EXCEPTION 'REQUEST_NOT_PAYABLE';
  END IF;

  SELECT * INTO v_user FROM public.users
   WHERE id=p_customer_id AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND OR v_user.status <> 'active'::public.account_status OR v_user.email_verified_at IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=p_customer_id AND role='customer'::public.app_role)
  THEN RAISE EXCEPTION 'VERIFIED_CUSTOMER_REQUIRED'; END IF;

  -- An already-created/captured intent is always reused. Its saved amount is the
  -- agreed quote even if an operator later changes the catalogue price.
  SELECT * INTO v_intent FROM public.payment_intents pi
   WHERE pi.request_id=p_request_id AND pi.customer_id=p_customer_id AND pi.provider='paystack'
     AND pi.status IN ('captured'::public.payment_status,'created'::public.payment_status,'requires_action'::public.payment_status)
   ORDER BY CASE WHEN pi.status='captured'::public.payment_status THEN 0 ELSE 1 END,pi.created_at DESC
   LIMIT 1 FOR UPDATE;

  IF FOUND AND v_intent.status='captured'::public.payment_status THEN
    RETURN pg_catalog.jsonb_build_object(
      'intent_id',v_intent.id,'request_id',v_request.id,'amount_minor',v_intent.amount_minor,
      'currency',pg_catalog.btrim(v_intent.currency::text),'provider_reference',v_intent.provider_reference,
      'checkout_url',v_intent.checkout_url,'customer_email',v_user.email,'payment_status','captured',
      'initialize_required',false,'recovery_required',false
    );
  END IF;

  IF FOUND THEN
    IF v_intent.checkout_url IS NOT NULL THEN
      RETURN pg_catalog.jsonb_build_object(
        'intent_id',v_intent.id,'request_id',v_request.id,'amount_minor',v_intent.amount_minor,
        'currency',pg_catalog.btrim(v_intent.currency::text),'provider_reference',v_intent.provider_reference,
        'checkout_url',v_intent.checkout_url,'customer_email',v_user.email,'payment_status',v_intent.status::text,
        'initialize_required',false,'recovery_required',false
      );
    END IF;

    IF v_intent.checkout_initializing_at IS NULL
       OR v_intent.checkout_initializing_at < pg_catalog.now()-interval '45 seconds' THEN
      v_recovery := v_intent.checkout_initializing_at IS NOT NULL;
      UPDATE public.payment_intents SET checkout_initializing_at=pg_catalog.now(),updated_at=pg_catalog.now()
       WHERE id=v_intent.id RETURNING * INTO v_intent;
      RETURN pg_catalog.jsonb_build_object(
        'intent_id',v_intent.id,'request_id',v_request.id,'amount_minor',v_intent.amount_minor,
        'currency',pg_catalog.btrim(v_intent.currency::text),'provider_reference',v_intent.provider_reference,
        'checkout_url',NULL,'customer_email',v_user.email,'payment_status',v_intent.status::text,
        'initialize_required',true,'recovery_required',v_recovery,'initializing_at',v_intent.checkout_initializing_at
      );
    END IF;

    RETURN pg_catalog.jsonb_build_object(
      'intent_id',v_intent.id,'request_id',v_request.id,'amount_minor',v_intent.amount_minor,
      'currency',pg_catalog.btrim(v_intent.currency::text),'provider_reference',v_intent.provider_reference,
      'checkout_url',NULL,'customer_email',v_user.email,'payment_status',v_intent.status::text,
      'initialize_required',false,'recovery_required',false
    );
  END IF;

  -- First checkout must use the exact price version shown to the customer.
  SELECT * INTO v_price FROM public.service_pricing
   WHERE id=p_service_pricing_id AND service_id=v_request.service_id AND (request_id IS NULL OR request_id=p_request_id) AND active=true
   FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SERVICE_PRICE_CHANGED'; END IF;

  INSERT INTO public.payment_intents(
    request_id,customer_id,provider,provider_reference,amount_minor,currency,status,
    service_pricing_id,checkout_initializing_at
  ) VALUES (
    p_request_id,p_customer_id,'paystack',NULL,v_price.amount_minor,v_price.currency,'created',
    v_price.id,pg_catalog.now()
  ) RETURNING * INTO v_intent;

  UPDATE public.payment_intents SET provider_reference='nh_' || v_intent.id::text
   WHERE id=v_intent.id RETURNING * INTO v_intent;

  RETURN pg_catalog.jsonb_build_object(
    'intent_id',v_intent.id,'request_id',v_request.id,'amount_minor',v_intent.amount_minor,
    'currency',pg_catalog.btrim(v_intent.currency::text),'provider_reference',v_intent.provider_reference,
    'checkout_url',NULL,'customer_email',v_user.email,'payment_status',v_intent.status::text,
    'initialize_required',true,'recovery_required',false,'initializing_at',v_intent.checkout_initializing_at
  );
END;
$function$;


CREATE OR REPLACE FUNCTION public.record_paystack_payment_success(p_payment_intent_id uuid, p_provider_reference text, p_provider_event_id text, p_amount_minor bigint, p_currency text, p_payload_digest text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_intent public.payment_intents%ROWTYPE;
  v_event public.payment_events%ROWTYPE;
  v_request public.service_requests%ROWTYPE;
  v_inserted integer := 0;
  v_match jsonb;
  v_result text := 'captured';
BEGIN
  IF p_payment_intent_id IS NULL OR p_provider_reference IS NULL OR pg_catalog.length(p_provider_reference) NOT BETWEEN 1 AND 160
     OR p_provider_event_id IS NULL OR pg_catalog.length(p_provider_event_id) NOT BETWEEN 1 AND 200
     OR p_amount_minor IS NULL OR p_amount_minor <= 0
     OR p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$'
     OR p_payload_digest IS NULL OR p_payload_digest !~ '^[0-9a-f]{64}$'
  THEN RAISE EXCEPTION 'INVALID_VERIFIED_PAYMENT'; END IF;

  SELECT * INTO v_intent FROM public.payment_intents WHERE id=p_payment_intent_id FOR UPDATE;
  IF NOT FOUND OR v_intent.provider <> 'paystack' OR v_intent.provider_reference <> p_provider_reference THEN
    RAISE EXCEPTION 'PAYMENT_INTENT_NOT_FOUND';
  END IF;
  IF v_intent.amount_minor <> p_amount_minor OR pg_catalog.btrim(v_intent.currency::text) <> p_currency THEN
    RAISE EXCEPTION 'PAYMENT_AMOUNT_OR_CURRENCY_MISMATCH';
  END IF;

  SELECT * INTO v_event FROM public.payment_events WHERE provider_event_id=p_provider_event_id;
  IF FOUND THEN
    IF v_event.payment_intent_id <> v_intent.id OR v_event.event_type <> 'charge.success' THEN
      RAISE EXCEPTION 'PAYMENT_EVENT_REPLAY_MISMATCH';
    END IF;
  ELSE
    INSERT INTO public.payment_events(payment_intent_id,provider_event_id,event_type,payload_digest,verified_at)
    VALUES(v_intent.id,p_provider_event_id,'charge.success',p_payload_digest,pg_catalog.now())
    ON CONFLICT (provider_event_id) DO NOTHING;
    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    IF v_inserted=0 THEN
      SELECT * INTO v_event FROM public.payment_events WHERE provider_event_id=p_provider_event_id;
      IF NOT FOUND OR v_event.payment_intent_id <> v_intent.id OR v_event.event_type <> 'charge.success' THEN
        RAISE EXCEPTION 'PAYMENT_EVENT_REPLAY_MISMATCH';
      END IF;
    END IF;
  END IF;

  IF v_intent.status='captured'::public.payment_status THEN
    SELECT * INTO v_request FROM public.service_requests WHERE id=v_intent.request_id;
    RETURN pg_catalog.jsonb_build_object(
      'status',CASE WHEN v_request.payment_state='refund_pending' THEN 'refund_pending' ELSE 'captured' END,
      'request_id',v_intent.request_id,'already_processed',true
    );
  END IF;

  UPDATE public.payment_intents SET status='captured'::public.payment_status,
    paid_at=COALESCE(paid_at,pg_catalog.now()),updated_at=pg_catalog.now()
   WHERE id=v_intent.id;

  SELECT * INTO v_request FROM public.service_requests WHERE id=v_intent.request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_REQUEST_NOT_FOUND'; END IF;
  IF v_request.status='completed'::public.request_status THEN
    UPDATE public.service_requests SET payment_state='paid',updated_at=pg_catalog.now()
     WHERE id=v_request.id;
    v_match := pg_catalog.jsonb_build_object('matched',0,'status','completed','reason','payment_after_service_completion');
  ELSE
    -- Payment may complete after the customer cancelled or the request changed.
    -- Record the charge and queue a full refund for operator review, but never match it.
    INSERT INTO public.refunds(payment_intent_id,amount_minor,reason_code,status)
    SELECT v_intent.id,v_intent.amount_minor,'request_not_matchable_after_payment','pending'
     WHERE NOT EXISTS (SELECT 1 FROM public.refunds r WHERE r.payment_intent_id=v_intent.id AND r.status IN ('pending','processing','succeeded'));
    UPDATE public.service_requests SET payment_state='refund_pending',updated_at=pg_catalog.now()
     WHERE id=v_request.id AND payment_state <> 'refunded';
    v_result := 'refund_pending';
    v_match := pg_catalog.jsonb_build_object('matched',0,'status',v_request.status::text,'reason','request_not_matchable');
  END IF;

  INSERT INTO public.audit_events(actor_id,action,resource_type,resource_id,reason_code)
  VALUES(v_intent.customer_id,'payment.paystack_captured','payment_intent',v_intent.id,
    CASE WHEN v_result='captured' THEN 'provider_verified_amount_currency_and_signature_or_verify' ELSE 'payment_after_request_not_completed_refund_pending' END);
  INSERT INTO public.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  VALUES('payment.captured','payment_intent',v_intent.id,
    pg_catalog.jsonb_build_object('paymentIntentId',v_intent.id,'requestId',v_intent.request_id,'customerId',v_intent.customer_id,'status',v_result));
  RETURN pg_catalog.jsonb_build_object('status',v_result,'request_id',v_intent.request_id,'matching',v_match);
END;
$function$;


COMMIT;
