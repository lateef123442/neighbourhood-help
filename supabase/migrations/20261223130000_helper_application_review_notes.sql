-- Persist admin instructions for rejected / more-information helper applications.
ALTER TABLE public.helper_applications
  ADD COLUMN IF NOT EXISTS reviewer_note text;
ALTER TABLE public.verification_reviews
  ADD COLUMN IF NOT EXISTS reviewer_note text;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'helper_applications_reviewer_note_length') THEN
    ALTER TABLE public.helper_applications ADD CONSTRAINT helper_applications_reviewer_note_length
      CHECK (reviewer_note IS NULL OR pg_catalog.length(reviewer_note) <= 500);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'verification_reviews_reviewer_note_length') THEN
    ALTER TABLE public.verification_reviews ADD CONSTRAINT verification_reviews_reviewer_note_length
      CHECK (reviewer_note IS NULL OR pg_catalog.length(reviewer_note) <= 500);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.submit_helper_application(p_user_id uuid, p_full_name text, p_phone_e164 text, p_service_ids text[], p_area_names text[], p_available boolean, p_consent_version text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user public.users%ROWTYPE;
  v_application public.helper_applications%ROWTYPE;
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

  SELECT ha.*
     INTO v_application
     FROM public.helper_applications AS ha
    WHERE ha.user_id = p_user_id
    ORDER BY ha.created_at DESC
    LIMIT 1
    FOR UPDATE;

   IF FOUND AND v_application.status IN (
     'submitted'::public.helper_application_status,
     'under_review'::public.helper_application_status,
     'appeal_requested'::public.helper_application_status
   ) THEN
     RAISE EXCEPTION 'APPLICATION_ALREADY_UNDER_REVIEW';
   END IF;

   IF FOUND AND v_application.status <> 'more_information_required'::public.helper_application_status THEN
     v_application.id := NULL;
   END IF;

   IF v_application.id IS NOT NULL THEN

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

create or replace function public.get_helper_review_queue(p_reviewer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_reviewer public.users%rowtype;
  v_result jsonb;
begin
  if p_reviewer_id is null then raise exception 'REVIEWER_AUTH_REQUIRED'; end if;
  select u.* into v_reviewer from public.users u where u.id=p_reviewer_id and u.deleted_at is null for share;
  if not found or v_reviewer.status <> 'active'::public.account_status or v_reviewer.email_verified_at is null
     or not exists (
       select 1 from public.user_roles ur where ur.user_id=p_reviewer_id
        and ur.role in ('verification_reviewer'::public.app_role,'operations_admin'::public.app_role)
     ) then raise exception 'REVIEWER_ACCESS_REQUIRED'; end if;

  select coalesce(pg_catalog.jsonb_agg(q.application order by q.created_at),'[]'::jsonb)
    into v_result
    from (
      select ha.created_at,
        pg_catalog.jsonb_build_object(
          'id',ha.id,
          'status',ha.status::text,
          'full_name',ha.full_name,
          'email',u.email,
          'phone_e164',ha.phone_e164,
          'availability_preference',ha.availability_preference,
          'submitted_at',ha.submitted_at,
          'review_due_at',ha.review_due_at,
          'created_at',ha.created_at,
          'services',coalesce((
            select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id',s.id,'name',s.name) order by s.name)
            from public.helper_application_services hasv join public.services s on s.id=hasv.service_id
            where hasv.application_id=ha.id
          ),'[]'::jsonb),
          'areas',coalesce((
            select pg_catalog.jsonb_agg(a.name order by a.name)
            from public.helper_application_areas haav join public.areas a on a.id=haav.area_id
            where haav.application_id=ha.id
          ),'[]'::jsonb),
          'evidence',coalesce((
            select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
              'id',ve.id,'kind',ve.kind,'mime_type',ve.mime_type,'byte_size',ve.byte_size,
              'scan_state',ve.scan_state,'review_state',ve.review_state,'created_at',ve.created_at
            ) order by ve.created_at)
            from public.verification_evidence ve
            where ve.application_id=ha.id and ve.deleted_at is null
          ),'[]'::jsonb),
          'reviewer_note',ha.reviewer_note,
          'nin_last4',pi.nin_last4,
          'manual_nin_status',coalesce(pi.manual_nin_status,'not_submitted'),
          'nin_last_viewed_at',pi.nin_last_viewed_at,
          'whatsapp_e164',pi.whatsapp_e164,
          'phone_verified_at',pi.phone_verified_at
        ) as application
      from public.helper_applications ha
      join public.users u on u.id=ha.user_id
      left join public.helper_private_identity pi on pi.application_id=ha.id
      where ha.status in (
        'submitted'::public.helper_application_status,
        'under_review'::public.helper_application_status,
        'more_information_required'::public.helper_application_status,
        'appeal_requested'::public.helper_application_status
      )
      order by ha.created_at
      limit 100
    ) q;
  return pg_catalog.jsonb_build_object('applications',v_result,'generated_at',pg_catalog.now());
end;
$function$;
REVOKE ALL ON FUNCTION public.get_helper_review_queue(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_helper_review_queue(uuid) TO service_role;

create or replace function public.record_helper_application_decision(
  p_reviewer_id uuid,
  p_application_id uuid,
  p_decision text,
  p_reason_code text,
  p_notes_reference text,
  p_reviewer_note text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_reviewer public.users%rowtype;
  v_application public.helper_applications%rowtype;
  v_identity public.helper_private_identity%rowtype;
  v_reviewer_note text;
  v_event_id uuid;
begin
  if p_reviewer_id is null or p_application_id is null
     or p_decision not in ('approved','rejected','more_information_required')
     or p_reason_code is null or p_reason_code !~ '^[a-z][a-z0-9_]{1,63}$'
     or (p_notes_reference is not null and pg_catalog.length(p_notes_reference)>200)
     or (p_reviewer_note is not null and pg_catalog.length(pg_catalog.btrim(p_reviewer_note))>500)
  then raise exception 'INVALID_REVIEW_DECISION'; end if;

  v_reviewer_note := nullif(pg_catalog.btrim(p_reviewer_note),'');
  if p_decision in ('rejected','more_information_required') and v_reviewer_note is null then
    v_reviewer_note := 'The review team needs you to correct your application. Please contact support for guidance before reapplying.';
  end if;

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

  select pi.* into v_identity from public.helper_private_identity pi
   where pi.application_id=v_application.id for update;
  if p_decision='approved' then
    if not found or v_identity.nin_ciphertext is null or v_identity.nin_last_viewed_at is null then
      raise exception 'MANUAL_NIN_REVIEW_REQUIRED';
    end if;
    if v_identity.phone_verified_at is null then
      raise exception 'MANUAL_CONTACT_REVIEW_REQUIRED';
    end if;
  end if;

  update public.helper_applications
     set status=p_decision::public.helper_application_status,
         reviewed_by=p_reviewer_id,reviewed_at=pg_catalog.now(),
         decision_reason_code=p_reason_code,reviewer_note=v_reviewer_note,updated_at=pg_catalog.now()
   where id=v_application.id returning * into v_application;

  insert into public.verification_reviews(application_id,reviewer_id,decision,reason_code,notes_reference,reviewer_note)
  values (v_application.id,p_reviewer_id,p_decision,p_reason_code,p_notes_reference,v_reviewer_note);

  if p_decision='approved' then
    update public.helper_private_identity
       set manual_nin_status='verified',reviewed_by=p_reviewer_id,reviewed_at=pg_catalog.now(),
           nin_ciphertext=null,updated_at=pg_catalog.now()
     where application_id=v_application.id;

    update public.helper_profiles
       set approval_state='approved'::public.helper_approval_state,
           photo_check_state='not_submitted'::public.photo_check_state,
           verified_phone=true,availability_state='offline',updated_at=pg_catalog.now()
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
           nin_ciphertext=null,updated_at=pg_catalog.now()
     where application_id=v_application.id;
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
    pg_catalog.jsonb_build_object('applicationId',v_application.id,'applicantId',v_application.user_id,'decision',p_decision,'reasonCode',p_reason_code,'reviewerNote',v_reviewer_note)
  ) returning id into v_event_id;

  -- Insert immediately for the applicant; the outbox dispatcher deduplicates by eventId.
  insert into public.notifications(user_id,kind,payload_reference)
  values (
    v_application.user_id,
    'helper_application.decision_recorded',
    pg_catalog.jsonb_build_object(
      'eventId',v_event_id,
      'eventType','helper_application.decision_recorded',
      'aggregateType','helper_application',
      'aggregateId',v_application.id,
      'createdAt',pg_catalog.now(),
      'decision',p_decision,
      'reviewerNote',v_reviewer_note
    )
  );

  return pg_catalog.jsonb_build_object(
    'id',v_application.id,'status',v_application.status::text,
    'reviewed_at',v_application.reviewed_at,'decision_reason_code',v_application.decision_reason_code,
    'reviewer_note',v_application.reviewer_note
  );
end;
$function$;
REVOKE ALL ON FUNCTION public.record_helper_application_decision(uuid, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_helper_application_decision(uuid, uuid, text, text, text, text) TO service_role;
