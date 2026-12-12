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

REVOKE ALL ON FUNCTION public.get_helper_work(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_helper_work(uuid) TO service_role;
