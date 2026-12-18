begin;

-- Applicants upload the NIN card/slip image; they do not type their NIN into the app.
-- Keep legacy encrypted fields nullable for backward compatibility, but do not use them
-- as an approval prerequisite for new image-only applications.
alter table public.helper_private_identity alter column nin_last4 drop not null;
do $migration$
declare r record;
begin
  for r in
    select conname from pg_catalog.pg_constraint
     where conrelid = 'public.helper_private_identity'::regclass
       and contype = 'c'
       and pg_catalog.pg_get_constraintdef(oid) ilike '%nin_last4%'
  loop
    execute pg_catalog.format('alter table public.helper_private_identity drop constraint %I', r.conname);
  end loop;
end;
$migration$;
alter table public.helper_private_identity
  add constraint helper_private_identity_nin_last4_check
  check (nin_last4 is null or nin_last4 ~ '^[0-9]{4}$');

create or replace function public.store_helper_private_identity_contact(
  p_user_id uuid,
  p_application_id uuid,
  p_whatsapp_e164 text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_application public.helper_applications%rowtype;
  v_due timestamptz;
begin
  if p_user_id is null or p_application_id is null
     or p_whatsapp_e164 is null or p_whatsapp_e164 !~ '^[+][1-9][0-9]{7,14}$' then
    raise exception using errcode='P0001', message='INVALID_MANUAL_IDENTITY_INPUT';
  end if;

  if not exists (
    select 1 from public.users u
     where u.id=p_user_id and u.status::text='active'
       and u.email_verified_at is not null and u.deleted_at is null
  ) or not exists (
    select 1 from public.user_roles ur
     where ur.user_id=p_user_id and ur.role::text='customer'
  ) then
    raise exception using errcode='P0001', message='CUSTOMER_ACCESS_REQUIRED';
  end if;

  select ha.* into v_application
    from public.helper_applications ha
   where ha.id=p_application_id and ha.user_id=p_user_id
   for update;
  if not found or v_application.status not in (
    'submitted'::public.helper_application_status,
    'under_review'::public.helper_application_status,
    'more_information_required'::public.helper_application_status
  ) then
    raise exception using errcode='P0001', message='APPLICATION_NOT_REVIEWABLE';
  end if;

  v_due := coalesce(v_application.submitted_at, pg_catalog.now()) + interval '24 hours';

  insert into public.helper_private_identity (
    application_id,user_id,nin_ciphertext,nin_last4,whatsapp_e164,manual_nin_status,
    nin_last_viewed_at,phone_verified_at,reviewed_by,reviewed_at,created_at,updated_at
  ) values (
    p_application_id,p_user_id,null,null,p_whatsapp_e164,'pending',
    null,null,null,null,pg_catalog.now(),pg_catalog.now()
  )
  on conflict (application_id) do update set
    nin_ciphertext=null,
    nin_last4=null,
    whatsapp_e164=excluded.whatsapp_e164,
    manual_nin_status='pending',
    nin_last_viewed_at=null,
    phone_verified_at=null,
    reviewed_by=null,
    reviewed_at=null,
    updated_at=pg_catalog.now();

  update public.helper_applications
     set review_due_at=v_due, updated_at=pg_catalog.now()
   where id=p_application_id;

  update public.helper_profiles
     set verified_phone=false,
         availability_state='offline',
         approval_state='pending'::public.helper_approval_state,
         updated_at=pg_catalog.now()
   where user_id=p_user_id;

  insert into public.audit_events(actor_id,action,resource_type,resource_id,reason_code,metadata)
  values (p_user_id,'helper_identity.image_only_submission','helper_application',p_application_id,
          'nin_card_image_review',
          pg_catalog.jsonb_build_object('nin_card_image_required',true,'additional_document_optional',true,'whatsapp_provided',true,'review_due_at',v_due));

  return pg_catalog.jsonb_build_object(
    'application_id',p_application_id,
    'nin_last4',null,
    'manual_nin_status','pending',
    'review_due_at',v_due
  );
end;
$function$;
revoke all on function public.store_helper_private_identity_contact(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.store_helper_private_identity_contact(uuid,uuid,text) to service_role;

-- Human approval is based on the required NIN-card image review plus a separately
-- confirmed phone/WhatsApp contact. No typed NIN/ciphertext reveal is required.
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

  select pi.* into v_identity from public.helper_private_identity pi
   where pi.application_id=v_application.id for update;
  if p_decision='approved' then
    if not found or v_identity.manual_nin_status <> 'verified' then
      raise exception 'MANUAL_NIN_REVIEW_REQUIRED';
    end if;
    if v_identity.phone_verified_at is null then
      raise exception 'MANUAL_CONTACT_REVIEW_REQUIRED';
    end if;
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
           nin_ciphertext=null,nin_last4=null,updated_at=pg_catalog.now()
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
           nin_ciphertext=null,nin_last4=null,updated_at=pg_catalog.now()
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
    pg_catalog.jsonb_build_object('applicationId',v_application.id,'applicantId',v_application.user_id,'decision',p_decision,'reasonCode',p_reason_code)
  );

  return pg_catalog.jsonb_build_object(
    'id',v_application.id,'status',v_application.status::text,
    'reviewed_at',v_application.reviewed_at,'decision_reason_code',v_application.decision_reason_code
  );
end;
$function$;
revoke all on function public.record_helper_application_decision_pre_nin_image_gate(uuid,uuid,text,text,text)
  from public,anon,authenticated,service_role;

-- When the required identity_front image is accepted or rejected by an authorised
-- reviewer, update the application identity-review state from that evidence decision.
create or replace function public.record_helper_evidence_review(
  p_reviewer_id uuid,
  p_evidence_id uuid,
  p_decision text,
  p_reason_code text
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_reviewer public.users%rowtype;
  v_evidence public.verification_evidence%rowtype;
begin
  if p_reviewer_id is null or p_evidence_id is null
     or p_decision not in ('accepted','rejected')
     or p_reason_code is null or p_reason_code !~ '^[a-z][a-z0-9_]{1,63}$'
  then raise exception 'INVALID_EVIDENCE_REVIEW'; end if;

  select * into v_reviewer from public.users
   where id=p_reviewer_id and status='active'::public.account_status
     and email_verified_at is not null and deleted_at is null for share;
  if not found or not exists (
    select 1 from public.user_roles
     where user_id=p_reviewer_id and role in ('verification_reviewer'::public.app_role,'operations_admin'::public.app_role)
  ) then raise exception 'REVIEWER_ACCESS_REQUIRED'; end if;

  select * into v_evidence from public.verification_evidence
   where id=p_evidence_id and deleted_at is null for update;
  if not found then raise exception 'EVIDENCE_NOT_FOUND'; end if;
  if v_evidence.scan_state <> 'clean' then raise exception 'EVIDENCE_NOT_SCAN_CLEARED'; end if;
  if v_evidence.review_state <> 'pending' then raise exception 'EVIDENCE_ALREADY_REVIEWED'; end if;

  update public.verification_evidence set review_state=p_decision where id=p_evidence_id;

  if v_evidence.kind='identity_front' then
    update public.helper_private_identity
       set manual_nin_status=case when p_decision='accepted' then 'verified' else 'rejected' end,
           nin_ciphertext=null,nin_last4=null,nin_last_viewed_at=null,
           reviewed_by=p_reviewer_id,reviewed_at=pg_catalog.now(),updated_at=pg_catalog.now()
     where application_id=v_evidence.application_id;
  end if;

  if p_decision='rejected' then
    update public.helper_applications
       set status='more_information_required'::public.helper_application_status,
           reviewed_by=p_reviewer_id,reviewed_at=pg_catalog.now(),
           decision_reason_code=p_reason_code,updated_at=pg_catalog.now()
     where id=v_evidence.application_id;
    update public.helper_profiles hp
       set approval_state='pending'::public.helper_approval_state,
           availability_state='offline',updated_at=pg_catalog.now()
      from public.helper_applications ha
     where ha.id=v_evidence.application_id and hp.user_id=ha.user_id;
  end if;

  insert into public.audit_events(actor_id,action,resource_type,resource_id,reason_code,metadata)
  values (p_reviewer_id,'helper_evidence.reviewed','helper_application',v_evidence.application_id,p_reason_code,
    pg_catalog.jsonb_build_object('evidenceId',p_evidence_id,'decision',p_decision));

  insert into public.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  values ('helper_evidence.reviewed','helper_application',v_evidence.application_id,
    pg_catalog.jsonb_build_object('applicationId',v_evidence.application_id,'evidenceId',p_evidence_id,'decision',p_decision));

  return pg_catalog.jsonb_build_object('evidenceId',p_evidence_id,'reviewState',p_decision);
end;
$function$;
revoke all on function public.record_helper_evidence_review(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.record_helper_evidence_review(uuid,uuid,text,text) to service_role;

commit;
