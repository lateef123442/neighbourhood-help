CREATE OR REPLACE FUNCTION public.update_approved_helper_profile(
  p_user_id uuid,
  p_full_name text,
  p_specialty text,
  p_service_ids text[],
  p_area_names text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user public.users%ROWTYPE;
  v_profile public.helper_profiles%ROWTYPE;
  v_application public.helper_applications%ROWTYPE;
  v_service_count integer;
  v_area_count integer;
  v_area_ids uuid[];
  v_previous_services jsonb;
  v_previous_areas jsonb;
  v_services jsonb;
  v_areas jsonb;
BEGIN
  IF p_user_id IS NULL
     OR p_full_name IS NULL OR pg_catalog.length(pg_catalog.btrim(p_full_name)) < 2
     OR pg_catalog.length(pg_catalog.btrim(p_full_name)) > 100
     OR p_specialty IS NULL OR pg_catalog.length(pg_catalog.btrim(p_specialty)) < 2
     OR pg_catalog.length(pg_catalog.btrim(p_specialty)) > 120
     OR p_service_ids IS NULL OR pg_catalog.cardinality(p_service_ids) < 1 OR pg_catalog.cardinality(p_service_ids) > 20
     OR p_area_names IS NULL OR pg_catalog.cardinality(p_area_names) < 1 OR pg_catalog.cardinality(p_area_names) > 30
  THEN
    RAISE EXCEPTION 'INVALID_HELPER_PROFILE_INPUT';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));

  SELECT u.* INTO v_user
    FROM public.users AS u
   WHERE u.id = p_user_id AND u.deleted_at IS NULL
   FOR UPDATE;

  IF NOT FOUND
     OR v_user.status <> 'active'::public.account_status
     OR v_user.email_verified_at IS NULL
  THEN
    RAISE EXCEPTION 'ACTIVE_VERIFIED_ACCOUNT_REQUIRED';
  END IF;

  SELECT hp.* INTO v_profile
    FROM public.helper_profiles AS hp
   WHERE hp.user_id = p_user_id
   FOR UPDATE;

  IF NOT FOUND OR v_profile.approval_state <> 'approved'::public.helper_approval_state THEN
    RAISE EXCEPTION 'HELPER_NOT_APPROVED';
  END IF;

  SELECT ha.* INTO v_application
    FROM public.helper_applications AS ha
   WHERE ha.user_id = p_user_id
     AND ha.status = 'approved'::public.helper_application_status
   ORDER BY ha.created_at DESC
   LIMIT 1
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'APPROVED_APPLICATION_NOT_FOUND';
  END IF;

  SELECT pg_catalog.count(*)::integer INTO v_service_count
    FROM public.services AS s
   WHERE s.active = true AND s.id = ANY(p_service_ids);
  IF v_service_count <> pg_catalog.cardinality(p_service_ids) THEN
    RAISE EXCEPTION 'INVALID_SERVICES';
  END IF;

  SELECT pg_catalog.count(*)::integer INTO v_area_count
    FROM public.areas AS a
   WHERE a.active = true
     AND pg_catalog.lower(a.name) IN (
       SELECT pg_catalog.lower(pg_catalog.btrim(value))
         FROM pg_catalog.unnest(p_area_names) AS requested(value)
     );
  IF v_area_count <> pg_catalog.cardinality(p_area_names) THEN
    RAISE EXCEPTION 'INVALID_AREAS';
  END IF;

  SELECT pg_catalog.array_agg(a.id ORDER BY a.name) INTO v_area_ids
    FROM public.areas AS a
   WHERE a.active = true
     AND pg_catalog.lower(a.name) IN (
       SELECT pg_catalog.lower(pg_catalog.btrim(value))
         FROM pg_catalog.unnest(p_area_names) AS requested(value)
     );

  SELECT COALESCE(pg_catalog.jsonb_agg(hasv.service_id ORDER BY hasv.service_id), '[]'::jsonb)
    INTO v_previous_services
    FROM public.helper_application_services AS hasv
   WHERE hasv.application_id = v_application.id;

  SELECT COALESCE(pg_catalog.jsonb_agg(a.name ORDER BY a.name), '[]'::jsonb)
    INTO v_previous_areas
    FROM public.helper_application_areas AS haav
    JOIN public.areas AS a ON a.id = haav.area_id
   WHERE haav.application_id = v_application.id;

  UPDATE public.helper_applications
     SET full_name = pg_catalog.btrim(p_full_name),
         updated_at = pg_catalog.now()
   WHERE id = v_application.id;

  UPDATE public.helper_profiles
     SET public_name = pg_catalog.btrim(p_full_name),
         specialty = pg_catalog.btrim(p_specialty),
         updated_at = pg_catalog.now()
   WHERE user_id = p_user_id;

  -- Replace the full service/area sets so removed skills stop receiving matches.
  DELETE FROM public.helper_application_services WHERE application_id = v_application.id;
  INSERT INTO public.helper_application_services(application_id, service_id)
  SELECT v_application.id, s.id
    FROM public.services AS s
   WHERE s.active = true AND s.id = ANY(p_service_ids);

  DELETE FROM public.helper_application_areas WHERE application_id = v_application.id;
  INSERT INTO public.helper_application_areas(application_id, area_id)
  SELECT v_application.id, a.id
    FROM public.areas AS a
   WHERE a.id = ANY(v_area_ids);

  DELETE FROM public.helper_services WHERE helper_id = p_user_id;
  INSERT INTO public.helper_services(helper_id, service_id, approval_state)
  SELECT p_user_id, s.id, 'approved'
    FROM public.services AS s
   WHERE s.active = true AND s.id = ANY(p_service_ids);

  DELETE FROM public.helper_areas WHERE helper_id = p_user_id;
  INSERT INTO public.helper_areas(helper_id, area_id, approval_state)
  SELECT p_user_id, a.id, 'approved'
    FROM public.areas AS a
   WHERE a.id = ANY(v_area_ids);

  SELECT COALESCE(pg_catalog.jsonb_agg(hasv.service_id ORDER BY hasv.service_id), '[]'::jsonb)
    INTO v_services
    FROM public.helper_application_services AS hasv
   WHERE hasv.application_id = v_application.id;

  SELECT COALESCE(pg_catalog.jsonb_agg(a.name ORDER BY a.name), '[]'::jsonb)
    INTO v_areas
    FROM public.helper_application_areas AS haav
    JOIN public.areas AS a ON a.id = haav.area_id
   WHERE haav.application_id = v_application.id;

  INSERT INTO public.audit_events(actor_id, action, resource_type, resource_id, reason_code, metadata)
  VALUES (
    p_user_id,
    'helper_profile.updated',
    'helper_profile',
    p_user_id,
    'helper_self_service_update',
    pg_catalog.jsonb_build_object(
      'application_id', v_application.id,
      'previous_services', v_previous_services,
      'updated_services', v_services,
      'previous_areas', v_previous_areas,
      'updated_areas', v_areas
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'id', v_application.id,
    'status', v_application.status::text,
    'full_name', pg_catalog.btrim(p_full_name),
    'specialty', pg_catalog.btrim(p_specialty),
    'phone_e164', v_application.phone_e164,
    'availability_preference', v_application.availability_preference,
    'submitted_at', v_application.submitted_at,
    'services', v_services,
    'areas', v_areas
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.update_approved_helper_profile(uuid, text, text, text[], text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_approved_helper_profile(uuid, text, text, text[], text[])
  TO service_role;
