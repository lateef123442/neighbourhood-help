CREATE OR REPLACE FUNCTION public.set_helper_availability(p_helper_id uuid, p_available boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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
       OR v_profile.photo_check_state <> 'verified'::public.photo_check_state
       OR NOT v_profile.verified_phone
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
REVOKE ALL ON FUNCTION public.set_helper_availability(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_helper_availability(uuid, boolean) TO service_role;
