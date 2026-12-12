CREATE OR REPLACE FUNCTION public.submit_helper_application(p_user_id uuid, p_full_name text, p_phone_e164 text, p_service_ids text[], p_area_names text[], p_available boolean, p_consent_version text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user public.users%ROWTYPE;
  v_application public.helper_applications%ROWTYPE;
  v_existing_id uuid;
  v_service_count integer;
  v_area_count integer;
  v_area_ids uuid[];
BEGIN
  IF p_user_id IS NULL
     OR p_full_name IS NULL OR pg_catalog.length(pg_catalog.btrim(p_full_name)) < 2
     OR pg_catalog.length(pg_catalog.btrim(p_full_name)) > 100
     OR p_phone_e164 IS NULL OR p_phone_e164 !~ '^\+[1-9][0-9]{7,14}$'
     OR p_available IS NULL
     OR p_consent_version IS NULL OR pg_catalog.length(pg_catalog.btrim(p_consent_version)) < 1
     OR pg_catalog.length(pg_catalog.btrim(p_consent_version)) > 40
     OR p_service_ids IS NULL OR pg_catalog.cardinality(p_service_ids) < 1 OR pg_catalog.cardinality(p_service_ids) > 20
     OR p_area_names IS NULL OR pg_catalog.cardinality(p_area_names) < 1 OR pg_catalog.cardinality(p_area_names) > 30
  THEN
    RAISE EXCEPTION 'INVALID_HELPER_APPLICATION_INPUT';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_catalog.unnest(p_service_ids) AS x(value)
              WHERE pg_catalog.length(pg_catalog.btrim(value)) = 0 OR pg_catalog.length(value) > 64)
     OR EXISTS (SELECT 1 FROM pg_catalog.unnest(p_area_names) AS x(value)
              WHERE pg_catalog.length(pg_catalog.btrim(value)) = 0 OR pg_catalog.length(value) > 80)
  THEN
    RAISE EXCEPTION 'INVALID_HELPER_APPLICATION_INPUT';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));

  SELECT u.*
    INTO v_user
    FROM public.users AS u
   WHERE u.id = p_user_id
     AND u.deleted_at IS NULL
   FOR UPDATE;

  IF NOT FOUND
     OR v_user.status <> 'active'::public.account_status
     OR v_user.email_verified_at IS NULL
  THEN
    RAISE EXCEPTION 'ACTIVE_VERIFIED_ACCOUNT_REQUIRED';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles AS ur
     WHERE ur.user_id = p_user_id AND ur.role = 'customer'::public.app_role
  ) THEN
    RAISE EXCEPTION 'CUSTOMER_ROLE_REQUIRED';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.helper_profiles AS hp
     WHERE hp.user_id = p_user_id AND hp.approval_state = 'approved'::public.helper_approval_state
  ) THEN
    RAISE EXCEPTION 'HELPER_ALREADY_APPROVED';
  END IF;

  SELECT pg_catalog.count(*)::integer
    INTO v_service_count
    FROM public.services AS s
   WHERE s.active = true AND s.id = ANY(p_service_ids);

  IF v_service_count <> pg_catalog.cardinality(p_service_ids) THEN
    RAISE EXCEPTION 'INVALID_SERVICES';
  END IF;

  SELECT pg_catalog.count(*)::integer
    INTO v_area_count
    FROM public.areas AS a
   WHERE a.active = true
     AND pg_catalog.lower(a.name) IN (
       SELECT pg_catalog.lower(pg_catalog.btrim(v))
         FROM pg_catalog.unnest(p_area_names) AS names(v)
     );

  IF v_area_count <> pg_catalog.cardinality(p_area_names) THEN
    RAISE EXCEPTION 'INVALID_AREAS';
  END IF;

  SELECT pg_catalog.array_agg(a.id ORDER BY a.name)
    INTO v_area_ids
    FROM public.areas AS a
   WHERE a.active = true
     AND pg_catalog.lower(a.name) IN (
       SELECT pg_catalog.lower(pg_catalog.btrim(v))
         FROM pg_catalog.unnest(p_area_names) AS names(v)
     );

  SELECT ha.id
    INTO v_existing_id
    FROM public.helper_applications AS ha
   WHERE ha.user_id = p_user_id
     AND ha.status IN ('submitted'::public.helper_application_status, 'under_review'::public.helper_application_status)
   ORDER BY ha.created_at DESC
   LIMIT 1
   FOR UPDATE;

  IF v_existing_id IS NOT NULL THEN
    RAISE EXCEPTION 'APPLICATION_ALREADY_UNDER_REVIEW';
  END IF;

  SELECT ha.*
    INTO v_application
    FROM public.helper_applications AS ha
   WHERE ha.user_id = p_user_id
     AND ha.status = 'more_information_required'::public.helper_application_status
   ORDER BY ha.created_at DESC
   LIMIT 1
   FOR UPDATE;

  IF FOUND THEN
    UPDATE public.helper_applications
       SET status = 'submitted'::public.helper_application_status,
           full_name = pg_catalog.btrim(p_full_name),
           phone_e164 = p_phone_e164,
           availability_preference = p_available,
           consent_version = pg_catalog.btrim(p_consent_version),
           verification_consent_at = pg_catalog.now(),
           submitted_at = pg_catalog.now(),
           reviewed_by = NULL,
           reviewed_at = NULL,
           decision_reason_code = NULL,
           updated_at = pg_catalog.now()
     WHERE id = v_application.id
     RETURNING * INTO v_application;

    DELETE FROM public.helper_application_services WHERE application_id = v_application.id;
    DELETE FROM public.helper_application_areas WHERE application_id = v_application.id;
  ELSE
    INSERT INTO public.helper_applications (
      user_id, status, full_name, phone_e164, availability_preference,
      consent_version, verification_consent_at, submitted_at
    )
    VALUES (
      p_user_id, 'submitted'::public.helper_application_status, pg_catalog.btrim(p_full_name),
      p_phone_e164, p_available, pg_catalog.btrim(p_consent_version), pg_catalog.now(), pg_catalog.now()
    )
    RETURNING * INTO v_application;
  END IF;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (p_user_id, 'helper'::public.app_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  INSERT INTO public.helper_profiles (user_id, public_name, availability_state, approval_state)
  VALUES (p_user_id, pg_catalog.btrim(p_full_name), 'offline', 'pending'::public.helper_approval_state)
  ON CONFLICT (user_id) DO UPDATE
    SET public_name = EXCLUDED.public_name,
        availability_state = 'offline',
        approval_state = 'pending'::public.helper_approval_state,
        updated_at = pg_catalog.now();

  INSERT INTO public.helper_application_services (application_id, service_id)
  SELECT v_application.id, s.id
    FROM public.services AS s
   WHERE s.active = true AND s.id = ANY(p_service_ids);

  INSERT INTO public.helper_application_areas (application_id, area_id)
  SELECT v_application.id, a.id
    FROM public.areas AS a
   WHERE a.id = ANY(v_area_ids);

  INSERT INTO public.audit_events (actor_id, action, resource_type, resource_id, reason_code)
  VALUES (p_user_id, 'helper_application.submitted', 'helper_application', v_application.id, 'applicant_submission');

  INSERT INTO public.outbox_events (event_type, aggregate_type, aggregate_id, payload)
  VALUES (
    'helper_application.submitted',
    'helper_application',
    v_application.id,
    pg_catalog.jsonb_build_object('applicationId', v_application.id, 'applicantId', p_user_id)
  );

  RETURN pg_catalog.jsonb_build_object(
    'id', v_application.id,
    'status', v_application.status::text,
    'full_name', v_application.full_name,
    'phone_e164', v_application.phone_e164,
    'availability_preference', v_application.availability_preference,
    'submitted_at', v_application.submitted_at,
    'services', COALESCE((
      SELECT pg_catalog.jsonb_agg(hasv.service_id ORDER BY hasv.service_id)
        FROM public.helper_application_services AS hasv
       WHERE hasv.application_id = v_application.id
    ), '[]'::jsonb),
    'areas', COALESCE((
      SELECT pg_catalog.jsonb_agg(a.name ORDER BY a.name)
        FROM public.helper_application_areas AS haav
        JOIN public.areas AS a ON a.id = haav.area_id
       WHERE haav.application_id = v_application.id
    ), '[]'::jsonb),
    'evidence_upload_enabled', false
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_helper_application(uuid, text, text, text[], text[], boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_helper_application(uuid, text, text, text[], text[], boolean, text) TO service_role;
