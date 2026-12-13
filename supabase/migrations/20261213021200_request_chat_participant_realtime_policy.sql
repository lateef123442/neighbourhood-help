-- Allow only participants to read their own chat parent rows; never allow client writes.
GRANT SELECT ON TABLE public.request_chats TO authenticated;
CREATE POLICY request_chats_participant_read ON public.request_chats
  FOR SELECT TO authenticated USING (customer_id=auth.uid() OR helper_id=auth.uid());
-- A full unique constraint allows safe ON CONFLICT(proposal_id) backfill.
DROP INDEX IF EXISTS public.request_chat_messages_proposal_uidx;
CREATE UNIQUE INDEX request_chat_messages_proposal_uidx ON public.request_chat_messages(proposal_id);
