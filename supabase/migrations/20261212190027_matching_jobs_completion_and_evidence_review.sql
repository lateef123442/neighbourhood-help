CREATE OR REPLACE FUNCTION public.confirm_service_completion(p_helper_id uuid, p_request_id uuid, p_token_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_request public.service_requests%ROWTYPE;
  v_assignment public.assignments%ROWTYPE;
  v_token public.completion_tokens%ROWTYPE;
  v_remaining integer;
BEGIN
  IF p_helper_id IS NULL OR p_request_id IS NULL OR p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$'
  THEN RAISE EXCEPTION 'INVALID_COMPLETION_CONFIRMATION_INPUT'; END IF;

  SELECT * INTO v_request FROM public.service_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_NOT_FOUND'; END IF;
  IF v_request.status <> 'awaiting_confirmation'::public.request_status THEN RAISE EXCEPTION 'REQUEST_NOT_AWAITING_CONFIRMATION'; END IF;

  SELECT * INTO v_assignment FROM public.assignments
   WHERE request_id = p_request_id AND helper_id = p_helper_id
     AND status = 'awaiting_confirmation'::public.assignment_status
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACTIVE_ASSIGNMENT_NOT_FOUND'; END IF;

  SELECT * INTO v_token FROM public.completion_tokens
   WHERE request_id = p_request_id AND consumed_at IS NULL
   ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND OR v_token.expires_at <= pg_catalog.now() OR v_token.attempt_count >= 10 THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'code', 'COMPLETION_CODE_EXPIRED');
  END IF;

  IF v_token.token_hash <> p_token_hash THEN
    UPDATE public.completion_tokens
       SET attempt_count = LEAST(attempt_count + 1, 10)
     WHERE id = v_token.id
     RETURNING 10 - attempt_count INTO v_remaining;
    RETURN pg_catalog.jsonb_build_object('success', false, 'code', 'INVALID_COMPLETION_CODE', 'attempts_remaining', v_remaining);
  END IF;

  UPDATE public.completion_tokens SET consumed_at = pg_catalog.now() WHERE id = v_token.id;
  UPDATE public.service_requests
     SET status = 'completed'::public.request_status,
         completed_at = pg_catalog.now(),
         updated_at = pg_catalog.now()
   WHERE id = p_request_id;
  UPDATE public.assignments
     SET status = 'completed'::public.assignment_status,
         ended_at = pg_catalog.now()
   WHERE id = v_assignment.id;
  UPDATE public.helper_profiles
     SET completed_jobs = completed_jobs + 1,
         availability_state = 'offline',
         updated_at = pg_catalog.now()
   WHERE user_id = p_helper_id;

  INSERT INTO public.request_status_events(request_id, from_status, to_status, actor_id, reason_code)
  VALUES (p_request_id, 'awaiting_confirmation'::public.request_status, 'completed'::public.request_status, p_helper_id, 'customer_confirmed_completion');

  INSERT INTO public.audit_events(actor_id, action, resource_type, resource_id, reason_code)
  VALUES (p_helper_id, 'request.completed', 'service_request', p_request_id, 'customer_completion_code');

  INSERT INTO public.outbox_events(event_type, aggregate_type, aggregate_id, payload)
  VALUES ('request.completed', 'service_request', p_request_id,
    pg_catalog.jsonb_build_object('requestId', p_request_id, 'helperId', p_helper_id, 'customerId', v_request.customer_id));

  RETURN pg_catalog.jsonb_build_object('success', true, 'requestId', p_request_id, 'status', 'completed');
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
          'address_snapshot', sr.address_snapshot,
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
          'assigned_at', ass.assigned_at
        ) AS item
      FROM public.assignments AS ass
      JOIN public.service_requests AS sr ON sr.id = ass.request_id
      JOIN public.services AS s ON s.id = sr.service_id
      JOIN public.areas AS ar ON ar.id = sr.area_id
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

CREATE OR REPLACE FUNCTION public.record_helper_evidence_review(p_reviewer_id uuid, p_evidence_id uuid, p_decision text, p_reason_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_reviewer public.users%ROWTYPE;
  v_evidence public.verification_evidence%ROWTYPE;
BEGIN
  IF p_reviewer_id IS NULL OR p_evidence_id IS NULL
     OR p_decision NOT IN ('accepted', 'rejected')
     OR p_reason_code IS NULL OR p_reason_code !~ '^[a-z][a-z0-9_]{1,63}$'
  THEN RAISE EXCEPTION 'INVALID_EVIDENCE_REVIEW'; END IF;

  SELECT * INTO v_reviewer FROM public.users
   WHERE id = p_reviewer_id AND status = 'active'::public.account_status
     AND email_verified_at IS NOT NULL AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.user_roles
     WHERE user_id = p_reviewer_id AND role IN ('verification_reviewer'::public.app_role, 'operations_admin'::public.app_role)
  ) THEN RAISE EXCEPTION 'REVIEWER_ACCESS_REQUIRED'; END IF;

  SELECT * INTO v_evidence FROM public.verification_evidence
   WHERE id = p_evidence_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'EVIDENCE_NOT_FOUND'; END IF;
  IF v_evidence.scan_state <> 'clean' THEN RAISE EXCEPTION 'EVIDENCE_NOT_SCAN_CLEARED'; END IF;
  IF v_evidence.review_state <> 'pending' THEN RAISE EXCEPTION 'EVIDENCE_ALREADY_REVIEWED'; END IF;

  UPDATE public.verification_evidence SET review_state = p_decision WHERE id = p_evidence_id;

  IF p_decision = 'rejected' THEN
    UPDATE public.helper_applications
       SET status = 'more_information_required'::public.helper_application_status,
           reviewed_by = p_reviewer_id,
           reviewed_at = pg_catalog.now(),
           decision_reason_code = p_reason_code,
           updated_at = pg_catalog.now()
     WHERE id = v_evidence.application_id;
    UPDATE public.helper_profiles hp
       SET approval_state = 'pending'::public.helper_approval_state,
           availability_state = 'offline',
           updated_at = pg_catalog.now()
      FROM public.helper_applications ha
     WHERE ha.id = v_evidence.application_id AND hp.user_id = ha.user_id;
  END IF;

  INSERT INTO public.audit_events(actor_id, action, resource_type, resource_id, reason_code, metadata)
  VALUES (p_reviewer_id, 'helper_evidence.reviewed', 'helper_application', v_evidence.application_id, p_reason_code,
    pg_catalog.jsonb_build_object('evidenceId', p_evidence_id, 'decision', p_decision));

  INSERT INTO public.outbox_events(event_type, aggregate_type, aggregate_id, payload)
  VALUES ('helper_evidence.reviewed', 'helper_application', v_evidence.application_id,
    pg_catalog.jsonb_build_object('applicationId', v_evidence.application_id, 'evidenceId', p_evidence_id, 'decision', p_decision));

  RETURN pg_catalog.jsonb_build_object('evidenceId', p_evidence_id, 'reviewState', p_decision);
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_helper_evidence_scan_result(p_evidence_id uuid, p_checksum_sha256 text, p_scan_result text, p_scanner_reference text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_evidence public.verification_evidence%ROWTYPE;
  v_state text;
BEGIN
  IF p_evidence_id IS NULL OR p_checksum_sha256 IS NULL OR p_checksum_sha256 !~ '^[0-9a-f]{64}$'
     OR p_scan_result NOT IN ('clean', 'rejected')
     OR p_scanner_reference IS NULL OR pg_catalog.length(p_scanner_reference) < 1 OR pg_catalog.length(p_scanner_reference) > 200
  THEN RAISE EXCEPTION 'INVALID_SCAN_RESULT'; END IF;

  SELECT * INTO v_evidence FROM public.verification_evidence
   WHERE id = p_evidence_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'EVIDENCE_NOT_FOUND'; END IF;

  v_state := CASE WHEN v_evidence.checksum_sha256 = p_checksum_sha256 AND p_scan_result = 'clean' THEN 'clean' ELSE 'rejected' END;
  UPDATE public.verification_evidence
     SET scan_state = v_state,
         review_state = CASE WHEN v_state = 'rejected' THEN 'rejected' ELSE 'pending' END
   WHERE id = p_evidence_id;

  INSERT INTO public.audit_events(actor_id, action, resource_type, resource_id, reason_code, metadata)
  SELECT NULL, 'helper_evidence.scan_completed', 'helper_application', v_evidence.application_id, v_state,
         pg_catalog.jsonb_build_object('evidenceId', p_evidence_id, 'scannerReference', p_scanner_reference)
  ;

  INSERT INTO public.outbox_events(event_type, aggregate_type, aggregate_id, payload)
  VALUES ('helper_evidence.scan_completed', 'helper_application', v_evidence.application_id,
    pg_catalog.jsonb_build_object('applicationId', v_evidence.application_id, 'evidenceId', p_evidence_id, 'scanState', v_state));

  RETURN pg_catalog.jsonb_build_object('evidenceId', p_evidence_id, 'scanState', v_state);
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
  ) OR NOT EXISTS (
    SELECT 1 FROM public.helper_areas
     WHERE helper_id = p_helper_id AND area_id = v_request.area_id AND approval_state = 'approved'
  ) THEN RAISE EXCEPTION 'HELPER_COVERAGE_NOT_APPROVED'; END IF;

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

CREATE OR REPLACE FUNCTION public.update_helper_assignment_status(p_helper_id uuid, p_request_id uuid, p_next_status request_status)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_request public.service_requests%ROWTYPE;
  v_assignment public.assignments%ROWTYPE;
  v_allowed boolean := false;
BEGIN
  IF p_helper_id IS NULL OR p_request_id IS NULL OR p_next_status IS NULL THEN
    RAISE EXCEPTION 'INVALID_JOB_STATUS_INPUT';
  END IF;

  SELECT * INTO v_request FROM public.service_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_NOT_FOUND'; END IF;

  SELECT * INTO v_assignment FROM public.assignments
   WHERE request_id = p_request_id AND helper_id = p_helper_id
     AND status NOT IN ('completed'::public.assignment_status, 'cancelled'::public.assignment_status)
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACTIVE_ASSIGNMENT_NOT_FOUND'; END IF;

  v_allowed := (v_request.status = 'assigned'::public.request_status AND p_next_status = 'on_the_way'::public.request_status)
    OR (v_request.status = 'on_the_way'::public.request_status AND p_next_status = 'in_progress'::public.request_status)
    OR (v_request.status = 'in_progress'::public.request_status AND p_next_status = 'awaiting_confirmation'::public.request_status);
  IF NOT v_allowed THEN RAISE EXCEPTION 'INVALID_JOB_STATUS_TRANSITION'; END IF;

  UPDATE public.service_requests SET status = p_next_status, updated_at = pg_catalog.now() WHERE id = p_request_id;
  UPDATE public.assignments SET status = p_next_status::text::public.assignment_status WHERE id = v_assignment.id;

  INSERT INTO public.request_status_events(request_id, from_status, to_status, actor_id, reason_code)
  VALUES (p_request_id, v_request.status, p_next_status, p_helper_id, 'helper_job_progress');

  INSERT INTO public.audit_events(actor_id, action, resource_type, resource_id, reason_code)
  VALUES (p_helper_id, 'helper.job_status_updated', 'service_request', p_request_id, p_next_status::text);

  INSERT INTO public.outbox_events(event_type, aggregate_type, aggregate_id, payload)
  VALUES ('request.status_updated', 'service_request', p_request_id,
    pg_catalog.jsonb_build_object('requestId', p_request_id, 'helperId', p_helper_id, 'status', p_next_status::text));

  RETURN pg_catalog.jsonb_build_object('success', true, 'requestId', p_request_id, 'status', p_next_status::text);
END;
$function$;

REVOKE ALL ON FUNCTION public.match_service_request_to_helpers(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_service_request_to_helpers(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.get_helper_work(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_helper_work(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.respond_to_helper_offer(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_helper_offer(uuid, uuid, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.update_helper_assignment_status(uuid, uuid, public.request_status) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_helper_assignment_status(uuid, uuid, public.request_status) TO service_role;
REVOKE ALL ON FUNCTION public.store_customer_completion_token(uuid, uuid, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.store_customer_completion_token(uuid, uuid, text, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.confirm_service_completion(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_service_completion(uuid, uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.record_helper_evidence_scan_result(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_helper_evidence_scan_result(uuid, text, text, text) TO service_role;
REVOKE ALL ON FUNCTION public.record_helper_evidence_review(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_helper_evidence_review(uuid, uuid, text, text) TO service_role;
