begin;

-- Require the applicant's uploaded NIN card/slip image to pass both the
-- private malware scan and a separate human evidence decision before helper
-- approval. The additional identity_back document remains optional.
-- Preserve the existing identity/contact/role/audit logic behind a private
-- function and expose a narrow wrapper for the authenticated review API.

alter function public.record_helper_application_decision(uuid, uuid, text, text, text)
  rename to record_helper_application_decision_pre_nin_image_gate;

revoke all on function public.record_helper_application_decision_pre_nin_image_gate(uuid, uuid, text, text, text)
  from public, anon, authenticated, service_role;

create function public.record_helper_application_decision(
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
         and ve.scan_state = 'clean'
         and ve.review_state = 'accepted'
    ) then
      raise exception using errcode = 'P0001', message = 'NIN_DOCUMENT_REVIEW_REQUIRED';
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

comment on function public.record_helper_application_decision(uuid, uuid, text, text, text) is
  'Requires a malware-scan-clean and reviewer-accepted identity_front NIN document, plus the existing audited manual NIN and contact checks, before helper approval.';

commit;
