-- Electronic helper identity checks. The full NIN is sent directly to Smile ID by its mobile SDK
-- and is deliberately never written to this database.
CREATE TABLE IF NOT EXISTS public.helper_nin_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.helper_applications(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'created'
    CHECK (status IN ('created', 'submitted', 'under_review', 'verified', 'rejected', 'error')),
  provider_job_id text UNIQUE,
  provider_user_id text,
  result_code text,
  consent_version text NOT NULL,
  consented_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS helper_nin_verifications_application_created_idx
  ON public.helper_nin_verifications(application_id, created_at DESC);
CREATE INDEX IF NOT EXISTS helper_nin_verifications_user_created_idx
  ON public.helper_nin_verifications(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS helper_nin_verifications_one_active_attempt_idx
  ON public.helper_nin_verifications(application_id)
  WHERE status IN ('created', 'submitted', 'under_review');

ALTER TABLE public.helper_nin_verifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.helper_nin_verifications FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.helper_nin_verifications TO service_role;

CREATE OR REPLACE FUNCTION public.get_helper_review_queue(p_reviewer_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_reviewer public.users%ROWTYPE;
  v_result jsonb;
BEGIN
  IF p_reviewer_id IS NULL THEN RAISE EXCEPTION 'REVIEWER_AUTH_REQUIRED'; END IF;

  SELECT u.* INTO v_reviewer
    FROM public.users AS u
   WHERE u.id = p_reviewer_id AND u.deleted_at IS NULL
   FOR SHARE;

  IF NOT FOUND OR v_reviewer.status <> 'active'::public.account_status OR v_reviewer.email_verified_at IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.user_roles AS ur
        WHERE ur.user_id = p_reviewer_id
          AND ur.role IN ('verification_reviewer'::public.app_role, 'operations_admin'::public.app_role)
     )
  THEN RAISE EXCEPTION 'REVIEWER_ACCESS_REQUIRED'; END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(q.application ORDER BY q.created_at), '[]'::jsonb)
    INTO v_result
    FROM (
      SELECT ha.created_at,
        pg_catalog.jsonb_build_object(
          'id', ha.id,
          'status', ha.status::text,
          'full_name', ha.full_name,
          'email', u.email,
          'phone_e164', ha.phone_e164,
          'availability_preference', ha.availability_preference,
          'submitted_at', ha.submitted_at,
          'created_at', ha.created_at,
          'services', COALESCE((
            SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', s.id, 'name', s.name) ORDER BY s.name)
              FROM public.helper_application_services AS hasv
              JOIN public.services AS s ON s.id = hasv.service_id
             WHERE hasv.application_id = ha.id
          ), '[]'::jsonb),
          'areas', COALESCE((
            SELECT pg_catalog.jsonb_agg(a.name ORDER BY a.name)
              FROM public.helper_application_areas AS haav
              JOIN public.areas AS a ON a.id = haav.area_id
             WHERE haav.application_id = ha.id
          ), '[]'::jsonb),
          'evidence', COALESCE((
            SELECT pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'id', ve.id,
                'kind', ve.kind,
                'mime_type', ve.mime_type,
                'byte_size', ve.byte_size,
                'scan_state', ve.scan_state,
                'review_state', ve.review_state,
                'created_at', ve.created_at
              ) ORDER BY ve.created_at
            )
              FROM public.verification_evidence AS ve
             WHERE ve.application_id = ha.id AND ve.deleted_at IS NULL
          ), '[]'::jsonb),
          'nin_verification', (
            SELECT pg_catalog.jsonb_build_object(
              'status', hn.status,
              'provider_job_id', hn.provider_job_id,
              'result_code', hn.result_code,
              'completed_at', hn.completed_at
            )
              FROM public.helper_nin_verifications AS hn
             WHERE hn.application_id = ha.id
             ORDER BY hn.created_at DESC
             LIMIT 1
          )
        ) AS application
      FROM public.helper_applications AS ha
      JOIN public.users AS u ON u.id = ha.user_id
      WHERE ha.status IN (
        'submitted'::public.helper_application_status,
        'under_review'::public.helper_application_status,
        'more_information_required'::public.helper_application_status,
        'appeal_requested'::public.helper_application_status
      )
      ORDER BY ha.created_at
      LIMIT 100
    ) AS q;

  RETURN pg_catalog.jsonb_build_object(
    'applications', v_result,
    'generated_at', pg_catalog.now()
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_helper_application_decision(p_reviewer_id uuid, p_application_id uuid, p_decision text, p_reason_code text, p_notes_reference text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_reviewer public.users%ROWTYPE;
  v_application public.helper_applications%ROWTYPE;
BEGIN
  IF p_reviewer_id IS NULL OR p_application_id IS NULL
     OR p_decision NOT IN ('approved', 'rejected', 'more_information_required')
     OR p_reason_code IS NULL OR p_reason_code !~ '^[a-z][a-z0-9_]{1,63}$'
     OR (p_notes_reference IS NOT NULL AND pg_catalog.length(p_notes_reference) > 200)
  THEN RAISE EXCEPTION 'INVALID_REVIEW_DECISION'; END IF;

  SELECT u.* INTO v_reviewer
    FROM public.users AS u
   WHERE u.id = p_reviewer_id AND u.deleted_at IS NULL
   FOR SHARE;

  IF NOT FOUND OR v_reviewer.status <> 'active'::public.account_status OR v_reviewer.email_verified_at IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.user_roles AS ur
        WHERE ur.user_id = p_reviewer_id
          AND ur.role IN ('verification_reviewer'::public.app_role, 'operations_admin'::public.app_role)
     )
  THEN RAISE EXCEPTION 'REVIEWER_ACCESS_REQUIRED'; END IF;

  SELECT ha.* INTO v_application
    FROM public.helper_applications AS ha
   WHERE ha.id = p_application_id
   FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'APPLICATION_NOT_FOUND'; END IF;
  IF v_application.status NOT IN (
    'submitted'::public.helper_application_status,
    'under_review'::public.helper_application_status,
    'more_information_required'::public.helper_application_status,
    'appeal_requested'::public.helper_application_status
  ) THEN RAISE EXCEPTION 'APPLICATION_NOT_REVIEWABLE'; END IF;

  IF p_decision = 'approved' THEN
    IF NOT (
      (
        EXISTS (SELECT 1 FROM public.verification_evidence AS ve
                 WHERE ve.application_id = v_application.id AND ve.kind = 'profile_photo'
                   AND ve.deleted_at IS NULL AND ve.scan_state = 'clean' AND ve.review_state = 'accepted')
        AND EXISTS (SELECT 1 FROM public.verification_evidence AS ve
                     WHERE ve.application_id = v_application.id AND ve.kind = 'identity_front'
                       AND ve.deleted_at IS NULL AND ve.scan_state = 'clean' AND ve.review_state = 'accepted')
        AND EXISTS (SELECT 1 FROM public.verification_evidence AS ve
                     WHERE ve.application_id = v_application.id AND ve.kind = 'identity_back'
                       AND ve.deleted_at IS NULL AND ve.scan_state = 'clean' AND ve.review_state = 'accepted')
      )
      OR EXISTS (
        SELECT 1
          FROM public.helper_nin_verifications AS hn
         WHERE hn.id = (
           SELECT latest.id
             FROM public.helper_nin_verifications AS latest
            WHERE latest.application_id = v_application.id
            ORDER BY latest.created_at DESC
            LIMIT 1
         )
           AND hn.status = 'verified'
           AND hn.completed_at IS NOT NULL
      )
    ) THEN RAISE EXCEPTION 'VERIFIED_EVIDENCE_REQUIRED'; END IF;
  END IF;

  UPDATE public.helper_applications
     SET status = p_decision::public.helper_application_status,
         reviewed_by = p_reviewer_id,
         reviewed_at = pg_catalog.now(),
         decision_reason_code = p_reason_code,
         updated_at = pg_catalog.now()
   WHERE id = v_application.id
   RETURNING * INTO v_application;

  INSERT INTO public.verification_reviews(application_id, reviewer_id, decision, reason_code, notes_reference)
  VALUES (v_application.id, p_reviewer_id, p_decision, p_reason_code, p_notes_reference);

  IF p_decision = 'approved' THEN
    UPDATE public.helper_profiles
       SET approval_state = 'approved'::public.helper_approval_state,
           photo_check_state = 'verified'::public.photo_check_state,
           availability_state = 'offline',
           updated_at = pg_catalog.now()
     WHERE user_id = v_application.user_id;

    INSERT INTO public.helper_services(helper_id, service_id, approval_state)
    SELECT v_application.user_id, hasv.service_id, 'approved'
      FROM public.helper_application_services AS hasv
     WHERE hasv.application_id = v_application.id
    ON CONFLICT (helper_id, service_id) DO UPDATE SET approval_state = 'approved';

    INSERT INTO public.helper_areas(helper_id, area_id, approval_state)
    SELECT v_application.user_id, haav.area_id, 'approved'
      FROM public.helper_application_areas AS haav
     WHERE haav.application_id = v_application.id
    ON CONFLICT (helper_id, area_id) DO UPDATE SET approval_state = 'approved';
  ELSIF p_decision = 'rejected' THEN
    UPDATE public.helper_profiles
       SET approval_state = 'rejected'::public.helper_approval_state,
           availability_state = 'offline',
           updated_at = pg_catalog.now()
     WHERE user_id = v_application.user_id;
    UPDATE public.helper_services SET approval_state = 'rejected' WHERE helper_id = v_application.user_id;
    UPDATE public.helper_areas SET approval_state = 'rejected' WHERE helper_id = v_application.user_id;
  ELSE
    UPDATE public.helper_profiles
       SET approval_state = 'pending'::public.helper_approval_state,
           availability_state = 'offline',
           updated_at = pg_catalog.now()
     WHERE user_id = v_application.user_id;
    UPDATE public.helper_services SET approval_state = 'pending' WHERE helper_id = v_application.user_id;
    UPDATE public.helper_areas SET approval_state = 'pending' WHERE helper_id = v_application.user_id;
  END IF;

  INSERT INTO public.audit_events(actor_id, action, resource_type, resource_id, reason_code)
  VALUES (p_reviewer_id, 'helper_application.decision_recorded', 'helper_application', v_application.id, p_reason_code);

  INSERT INTO public.outbox_events(event_type, aggregate_type, aggregate_id, payload)
  VALUES (
    'helper_application.decision_recorded',
    'helper_application',
    v_application.id,
    pg_catalog.jsonb_build_object(
      'applicationId', v_application.id,
      'applicantId', v_application.user_id,
      'decision', p_decision,
      'reasonCode', p_reason_code
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'id', v_application.id,
    'status', v_application.status::text,
    'reviewed_at', v_application.reviewed_at,
    'decision_reason_code', v_application.decision_reason_code
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_helper_review_queue(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_helper_review_queue(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.record_helper_application_decision(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_helper_application_decision(uuid, uuid, text, text, text) TO service_role;
