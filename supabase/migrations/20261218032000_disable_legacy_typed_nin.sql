begin;

-- The current helper application flow is image-only. New applicants do not type
-- NIN digits, and reviewers inspect the private NIN-card image instead of
-- revealing a stored typed-NIN value. Disable legacy RPC access for the old
-- encrypted typed-NIN store/reveal procedures. Keep their definitions for
-- historical reference, but no current Edge Function may call them.
revoke all on function public.store_helper_private_identity(uuid, uuid, text, text)
  from public, anon, authenticated, service_role;
revoke all on function public.get_helper_application_nin(uuid, uuid)
  from public, anon, authenticated, service_role;

commit;
