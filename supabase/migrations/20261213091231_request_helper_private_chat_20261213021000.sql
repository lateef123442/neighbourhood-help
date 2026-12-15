-- Private customer/helper chats, one per matched helper offer.
CREATE TABLE IF NOT EXISTS public.request_chats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.service_requests(id) ON DELETE CASCADE,
  request_offer_id uuid NOT NULL UNIQUE REFERENCES public.request_offers(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  helper_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  UNIQUE (request_id, request_offer_id)
);
CREATE INDEX IF NOT EXISTS request_chats_customer_last_idx ON public.request_chats(customer_id,last_message_at DESC);
CREATE INDEX IF NOT EXISTS request_chats_helper_last_idx ON public.request_chats(helper_id,last_message_at DESC);

CREATE TABLE IF NOT EXISTS public.request_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid NOT NULL REFERENCES public.request_chats(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  message_type text NOT NULL DEFAULT 'text' CHECK (message_type IN ('text','price_offer','system')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  proposal_id uuid REFERENCES public.request_price_proposals(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS request_chat_messages_chat_created_idx ON public.request_chat_messages(chat_id,created_at,id);
CREATE UNIQUE INDEX IF NOT EXISTS request_chat_messages_proposal_uidx ON public.request_chat_messages(proposal_id) WHERE proposal_id IS NOT NULL;

ALTER TABLE public.request_chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.request_chat_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.request_chats FROM PUBLIC,anon,authenticated;
REVOKE ALL ON TABLE public.request_chat_messages FROM PUBLIC,anon,authenticated;
GRANT ALL ON TABLE public.request_chats TO service_role;
GRANT ALL ON TABLE public.request_chat_messages TO service_role;
GRANT SELECT ON TABLE public.request_chat_messages TO authenticated;
CREATE POLICY request_chat_messages_participant_read ON public.request_chat_messages
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.request_chats c
      WHERE c.id=request_chat_messages.chat_id
        AND (c.customer_id=auth.uid() OR c.helper_id=auth.uid()))
  );

CREATE OR REPLACE FUNCTION public.touch_request_chat_last_message()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  UPDATE public.request_chats SET last_message_at=NEW.created_at WHERE id=NEW.chat_id;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS request_chat_touch_last_message ON public.request_chat_messages;
CREATE TRIGGER request_chat_touch_last_message AFTER INSERT ON public.request_chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.touch_request_chat_last_message();

CREATE OR REPLACE FUNCTION public.publish_request_price_proposal_to_chat()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_chat public.request_chats%ROWTYPE;
BEGIN
  SELECT * INTO v_chat FROM public.request_chats WHERE request_offer_id=NEW.request_offer_id;
  IF FOUND THEN
    INSERT INTO public.request_chat_messages(chat_id,sender_id,message_type,body,proposal_id,metadata)
    VALUES (v_chat.id,NEW.sender_id,'price_offer',
      CASE WHEN NEW.sender_role='helper' THEN 'Helper sent a price offer' ELSE 'Customer sent a counteroffer' END,
      NEW.id,jsonb_build_object('proposal_id',NEW.id,'sender_role',NEW.sender_role,
        'amount_minor',NEW.amount_minor,'currency',btrim(NEW.currency::text),
        'round_no',NEW.round_no,'status',NEW.status));
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS request_price_proposal_chat_event ON public.request_price_proposals;
CREATE TRIGGER request_price_proposal_chat_event AFTER INSERT ON public.request_price_proposals
  FOR EACH ROW EXECUTE FUNCTION public.publish_request_price_proposal_to_chat();

CREATE OR REPLACE FUNCTION public.update_request_price_chat_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    UPDATE public.request_chat_messages
       SET metadata=metadata || jsonb_build_object('status',NEW.status)
     WHERE proposal_id=NEW.id;
    IF NEW.status='accepted' THEN
      INSERT INTO public.request_chat_messages(chat_id,sender_id,message_type,body,metadata)
      SELECT c.id,NEW.sender_id,'system','The service price has been agreed.',
        jsonb_build_object('amount_minor',NEW.amount_minor,'currency',btrim(NEW.currency::text),'event','price_agreed')
      FROM public.request_chats c WHERE c.request_offer_id=NEW.request_offer_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS request_price_proposal_chat_update ON public.request_price_proposals;
CREATE TRIGGER request_price_proposal_chat_update AFTER UPDATE OF status ON public.request_price_proposals
  FOR EACH ROW EXECUTE FUNCTION public.update_request_price_chat_event();

DO $publication$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='request_chat_messages') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.request_chat_messages;
  END IF;
END;
$publication$;

REVOKE ALL ON FUNCTION public.touch_request_chat_last_message() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.publish_request_price_proposal_to_chat() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.update_request_price_chat_event() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.touch_request_chat_last_message() TO service_role;
GRANT EXECUTE ON FUNCTION public.publish_request_price_proposal_to_chat() TO service_role;
GRANT EXECUTE ON FUNCTION public.update_request_price_chat_event() TO service_role;
