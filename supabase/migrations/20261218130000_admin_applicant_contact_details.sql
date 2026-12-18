begin;

-- Only the already-authorised reviewer queue receives the applicant's WhatsApp
-- contact number. No NIN digits, typed identity metadata or storage paths are returned.
CREATE OR REPLACE FUNCTION public.get_helper_review_queue(p_reviewer_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
          'whatsapp_e164',pi.whatsapp_e164,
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
$function$

comment on function public.get_helper_review_queue(uuid) is
  'Returns pending helper applications, their contact email/phone/WhatsApp, service/area data and private evidence metadata only to active authorised reviewers.';

commit;
