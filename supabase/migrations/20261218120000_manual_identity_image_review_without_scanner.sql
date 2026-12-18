begin;

-- Identity documents are uploaded directly to the private bucket for admin review.
-- No automated malware/image scanner is part of this product workflow.
alter table public.verification_evidence
  alter column scan_state set default 'not_required';

alter table public.verification_evidence
  drop constraint if exists verification_evidence_scan_state_check;
update public.verification_evidence
   set scan_state='not_required'
 where scan_state='quarantined';
alter table public.verification_evidence
  add constraint verification_evidence_scan_state_check
  check (scan_state = any (array['not_required'::text,'clean'::text,'rejected'::text]));

-- The reviewer queue never returns typed-NIN metadata or scanner state.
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
              'review_state',ve.review_state,'created_at',ve.created_at
            ) order by ve.created_at)
            from public.verification_evidence ve
            where ve.application_id=ha.id and ve.deleted_at is null
              and ve.kind in ('identity_front','identity_back')
          ),'[]'::jsonb)
        ) as application
      from public.helper_applications ha
      join public.users u on u.id=ha.user_id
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
revoke all on function public.get_helper_review_queue(uuid) from public, anon, authenticated;
grant execute on function public.get_helper_review_queue(uuid) to service_role;

create or replace function public.record_helper_application_decision_pre_nin_image_gate(
  p_reviewer_id uuid,
  p_application_id uuid,
  p_decision text,
  p_reason_code text,
  p_notes_reference text default null
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_reviewer public.users%rowtype;
  v_application public.helper_applications%rowtype;
  v_identity public.helper_private_identity%rowtype;
begin
  if p_reviewer_id is null or p_application_id is null
     or p_decision not in ('approved','rejected','more_information_required')
     or p_reason_code is null or p_reason_code !~ '^[a-z][a-z0-9_]{1,63}$'
     or (p_notes_reference is not null and pg_catalog.length(p_notes_reference)>200)
  then raise exception 'INVALID_REVIEW_DECISION'; end if;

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
         decision_reason_code=p_reason_code,updated_at=pg_catalog.now()
   where id=v_application.id returning * into v_application;

  insert into public.verification_reviews(application_id,reviewer_id,decision,reason_code,notes_reference)
  values (v_application.id,p_reviewer_id,p_decision,p_reason_code,p_notes_reference);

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
    pg_catalog.jsonb_build_object('applicationId',v_application.id,'applicantId',v_application.user_id,'decision',p_decision,'reasonCode',p_reason_code)
  );

  return pg_catalog.jsonb_build_object(
    'id',v_application.id,'status',v_application.status::text,
    'reviewed_at',v_application.reviewed_at,'decision_reason_code',v_application.decision_reason_code
  );
end;
$function$;
revoke all on function public.record_helper_application_decision_pre_nin_image_gate(uuid, uuid, text, text, text)
  from public, anon, authenticated, service_role;

create or replace function public.record_helper_application_decision(
  p_reviewer_id uuid,
  p_application_id uuid,
  p_decision text,
  p_reason_code text,
  p_notes_reference text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_decision = 'approved' then
    if not exists (
      select 1
        from public.verification_evidence ve
       where ve.application_id = p_application_id
         and ve.kind = 'identity_front'
         and ve.deleted_at is null
         and ve.scan_state in ('not_required','clean')
         and ve.review_state <> 'rejected'
    ) then
      raise exception using errcode = 'P0001', message = 'NIN_DOCUMENT_REQUIRED';
    end if;
  end if;

  return public.record_helper_application_decision_pre_nin_image_gate(
    p_reviewer_id, p_application_id, p_decision, p_reason_code, p_notes_reference
  );
end;
$function$;

revoke all on function public.record_helper_application_decision(uuid, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.record_helper_application_decision(uuid, uuid, text, text, text)
  to service_role;

-- Evidence decisions are now recorded with the single application approval/rejection.
revoke all on function public.record_helper_evidence_review(uuid, uuid, text, text)
  from public, anon, authenticated, service_role;

comment on function public.record_helper_application_decision(uuid, uuid, text, text, text) is
  'Admin manually reviews the required private NIN-card image and makes one application approve/reject decision. A second supporting image is optional. No automated scan or separate image-acceptance step is required.';

commit;
