CREATE OR REPLACE FUNCTION public.mark_helper_phone_verified(p_user_id uuid, p_phone_e164 text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user public.users%ROWTYPE;
  v_application public.helper_applications%ROWTYPE;
  v_profile public.helper_profiles%ROWTYPE;
BEGIN
  IF p_user_id IS NULL OR p_phone_e164 IS NULL OR p_phone_e164 !~ '^\+[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION 'INVALID_PHONE_VERIFICATION_INPUT';
  END IF;

  SELECT * INTO v_user
    FROM public.users
   WHERE id = p_user_id
     AND deleted_at IS NULL
   FOR UPDATE;

  IF NOT FOUND OR v_user.status <> 'active'::public.account_status OR v_user.email_verified_at IS NULL THEN
    RAISE EXCEPTION 'ACTIVE_VERIFIED_ACCOUNT_REQUIRED';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles
     WHERE user_id = p_user_id AND role = 'helper'::public.app_role
  ) THEN RAISE EXCEPTION 'HELPER_ROLE_REQUIRED'; END IF;

  SELECT * INTO v_application
    FROM public.helper_applications
   WHERE user_id = p_user_id
     AND phone_e164 = p_phone_e164
     AND status IN (
       'submitted'::public.helper_application_status,
       'under_review'::public.helper_application_status,
       'more_information_required'::public.helper_application_status,
       'approved'::public.helper_application_status
     )
   ORDER BY created_at DESC
   LIMIT 1
   FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'PHONE_DOES_NOT_MATCH_HELPER_APPLICATION'; END IF;

  SELECT * INTO v_profile FROM public.helper_profiles WHERE user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'HELPER_PROFILE_NOT_FOUND'; END IF;

  UPDATE public.users
     SET phone_e164 = p_phone_e164,
         phone_verified_at = pg_catalog.now(),
         updated_at = pg_catalog.now()
   WHERE id = p_user_id;

  UPDATE public.helper_profiles
     SET verified_phone = true,
         updated_at = pg_catalog.now()
   WHERE user_id = p_user_id;

  INSERT INTO public.audit_events(actor_id, action, resource_type, resource_id, reason_code)
  VALUES (p_user_id, 'helper.phone_verified', 'helper_profile', p_user_id, 'supabase_auth_phone_change_confirmed');

  INSERT INTO public.outbox_events(event_type, aggregate_type, aggregate_id, payload)
  VALUES ('helper.phone_verified', 'helper_profile', p_user_id,
    pg_catalog.jsonb_build_object('helperId', p_user_id));

  RETURN pg_catalog.jsonb_build_object('verified', true, 'phone_e164', p_phone_e164);
END;
$function$;

REVOKE ALL ON FUNCTION public.mark_helper_phone_verified(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_helper_phone_verified(uuid, text) TO service_role;
