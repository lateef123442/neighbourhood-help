begin;

-- Restore the image-only NIN review path. The Dec 23 feedback migration
-- accidentally reinstated the retired typed-NIN ciphertext gate, so every
-- approval raised MANUAL_NIN_REVIEW_REQUIRED even when the applicant had
-- uploaded the required NIN card image. Keep reviewer notes and notifications.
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
         decision_reason_code=p_reason_code,reviewer_note=v_reviewer_note,updated_at=pg_catalog.now()
   where id=v_application.id returning * into v_application;

  insert into public.verification_reviews(application_id,reviewer_id,decision,reason_code,notes_reference,reviewer_note)
  values (v_application.id,p_reviewer_id,p_decision,p_reason_code,p_notes_reference,v_reviewer_note);

  if p_decision='approved' then
    update public.helper_private_identity
       set manual_nin_status='verified',reviewed_by=p_reviewer_id,reviewed_at=pg_catalog.now(),
           phone_verified_at=coalesce(phone_verified_at,pg_catalog.now()),
           nin_ciphertext=null,nin_last4=null,updated_at=pg_catalog.now()
     where application_id=v_application.id;

    update public.verification_evidence
       set review_state='accepted'
     where application_id=v_application.id and kind in ('identity_front','identity_back') and deleted_at is null;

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

COMMENT ON FUNCTION public.record_helper_application_decision(uuid, uuid, text, text, text, text) IS
  'Reviews image-only NIN evidence, records admin feedback, updates helper approval and sends an applicant notification.';

commit;
