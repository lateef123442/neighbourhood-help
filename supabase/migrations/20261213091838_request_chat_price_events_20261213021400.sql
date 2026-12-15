-- Keep the initial customer budget and final agreed amount visible as chat events.
CREATE OR REPLACE FUNCTION public.publish_request_price_proposal_to_chat()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_chat public.request_chats%ROWTYPE;
BEGIN
  SELECT * INTO v_chat FROM public.request_chats WHERE request_offer_id=NEW.request_offer_id;
  IF FOUND THEN
    UPDATE public.request_chat_messages
       SET metadata=metadata || jsonb_build_object('status','countered')
     WHERE chat_id=v_chat.id AND metadata->>'origin'='customer_budget';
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

CREATE OR REPLACE FUNCTION public.update_request_price_chat_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    UPDATE public.request_chat_messages
       SET metadata=metadata || jsonb_build_object('status',NEW.status)
     WHERE proposal_id=NEW.id;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.announce_request_chat_price_agreement()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_chat public.request_chats%ROWTYPE;
BEGIN
  IF OLD.agreed_price_minor IS NULL AND NEW.agreed_price_minor IS NOT NULL THEN
    FOR v_chat IN SELECT * FROM public.request_chats WHERE request_id=NEW.id LOOP
      UPDATE public.request_chat_messages
         SET metadata=metadata || jsonb_build_object('status','accepted')
       WHERE chat_id=v_chat.id AND metadata->>'origin'='customer_budget';
      INSERT INTO public.request_chat_messages(chat_id,sender_id,message_type,body,metadata)
      SELECT v_chat.id,NULL,'system','The customer and helper agreed on the service price.',
        jsonb_build_object('event','price_agreed','amount_minor',NEW.agreed_price_minor,
          'currency',btrim(NEW.agreed_currency::text))
      WHERE NOT EXISTS (SELECT 1 FROM public.request_chat_messages m
        WHERE m.chat_id=v_chat.id AND m.message_type='system' AND m.metadata->>'event'='price_agreed');
    END LOOP;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS service_request_chat_price_agreed ON public.service_requests;
CREATE TRIGGER service_request_chat_price_agreed
  AFTER UPDATE OF agreed_price_minor ON public.service_requests
  FOR EACH ROW WHEN (OLD.agreed_price_minor IS NULL AND NEW.agreed_price_minor IS NOT NULL)
  EXECUTE FUNCTION public.announce_request_chat_price_agreement();

REVOKE ALL ON FUNCTION public.announce_request_chat_price_agreement() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.announce_request_chat_price_agreement() TO service_role;
