-- Device registration for Expo Push Service.
-- The app never receives permission to read or write device tokens directly.
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA "extensions";

CREATE TABLE IF NOT EXISTS public.device_push_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  expo_push_token text NOT NULL UNIQUE,
  platform text NOT NULL CHECK (platform IN ('android','ios')),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  last_seen_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  disabled_at timestamptz,
  CONSTRAINT device_push_tokens_format_check CHECK (
    expo_push_token LIKE 'ExpoPushToken[%'
    OR expo_push_token LIKE 'ExponentPushToken[%'
  )
);
CREATE INDEX IF NOT EXISTS device_push_tokens_user_active_idx
  ON public.device_push_tokens(user_id,last_seen_at DESC)
  WHERE disabled_at IS NULL;

ALTER TABLE public.device_push_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.device_push_tokens FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.device_push_tokens TO service_role;

CREATE OR REPLACE FUNCTION public.notify_chat_message_recipient()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_request_id uuid;
  v_customer_id uuid;
  v_helper_id uuid;
  v_recipient_id uuid;
BEGIN
  -- System messages are displayed in the chat but should not create a push.
  IF NEW.sender_id IS NULL THEN RETURN NEW; END IF;

  SELECT rc.request_id,rc.customer_id,rc.helper_id
    INTO v_request_id,v_customer_id,v_helper_id
    FROM public.request_chats rc
   WHERE rc.id = NEW.chat_id;
  IF NOT FOUND THEN RETURN NEW; END IF;

  IF NEW.sender_id = v_customer_id THEN
    v_recipient_id := v_helper_id;
  ELSIF NEW.sender_id = v_helper_id THEN
    v_recipient_id := v_customer_id;
  ELSE
    RETURN NEW;
  END IF;

  INSERT INTO public.notifications(user_id,kind,payload_reference)
  VALUES (
    v_recipient_id,
    'chat.message_received',
    pg_catalog.jsonb_build_object(
      'eventId',NEW.id,
      'eventType','chat.message_received',
      'aggregateType','request_chat',
      'aggregateId',NEW.chat_id,
      'requestId',v_request_id,
      'chatId',NEW.chat_id,
      'messageId',NEW.id,
      'createdAt',NEW.created_at
    )
  );
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_chat_message_recipient() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS request_chat_message_notify_recipient ON public.request_chat_messages;
CREATE TRIGGER request_chat_message_notify_recipient
AFTER INSERT ON public.request_chat_messages
FOR EACH ROW
EXECUTE FUNCTION public.notify_chat_message_recipient();

CREATE OR REPLACE FUNCTION public.dispatch_expo_push_for_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_title text;
  v_body text;
  v_messages jsonb;
BEGIN
  IF NEW.kind = 'request.created' THEN
    v_title := 'Request received';
    v_body := 'We have received your service request.';
  ELSIF NEW.kind = 'request.offers_created' THEN
    v_title := 'New nearby request';
    v_body := 'A new service request is available in your area.';
  ELSIF NEW.kind = 'request.assigned' THEN
    v_title := 'Helper assigned';
    v_body := 'A helper has been assigned to your service request.';
  ELSIF NEW.kind = 'request.status_updated' THEN
    v_title := 'Service update';
    v_body := 'There is an update on your service request.';
  ELSIF NEW.kind = 'request.completed' THEN
    v_title := 'Service completed';
    v_body := 'Your service has been marked as completed.';
  ELSIF NEW.kind = 'request.cancelled' THEN
    v_title := 'Request cancelled';
    v_body := 'A service request has been cancelled.';
  ELSIF NEW.kind = 'chat.message_received' THEN
    v_title := 'New chat message';
    v_body := 'You have a new message about your service request.';
  ELSIF NEW.kind = 'customer.review_submitted' THEN
    v_title := 'New customer review';
    v_body := 'A customer has submitted a review.';
  ELSIF NEW.kind LIKE 'helper_application.%' THEN
    v_title := 'Helper application update';
    v_body := 'There is an update on your helper application.';
  ELSIF NEW.kind LIKE 'support.%' THEN
    v_title := 'Support update';
    v_body := 'There is an update to your support conversation.';
  ELSIF NEW.kind LIKE 'routine.%' THEN
    v_title := 'Routine reminder';
    v_body := 'You have an update about a saved service routine.';
  ELSE
    v_title := 'Neighbourhood Help';
    v_body := 'You have a new update in Neighbourhood Help.';
  END IF;

  SELECT pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'to',t.expo_push_token,
      'title',v_title,
      'body',v_body,
      'sound','default',
      'priority','high',
      'channelId','service-updates',
      'data',pg_catalog.jsonb_build_object(
        'notificationId',NEW.id,
        'kind',NEW.kind,
        'requestId',COALESCE(NEW.payload_reference->>'requestId',NEW.payload_reference->>'aggregateId'),
        'chatId',NEW.payload_reference->>'chatId',
        'messageId',NEW.payload_reference->>'messageId'
      )
    )
    ORDER BY t.last_seen_at DESC
  )
  INTO v_messages
  FROM (
    SELECT expo_push_token,last_seen_at
      FROM public.device_push_tokens
     WHERE user_id=NEW.user_id AND disabled_at IS NULL
     ORDER BY last_seen_at DESC
     LIMIT 100
  ) t;

  IF v_messages IS NOT NULL AND pg_catalog.jsonb_array_length(v_messages) > 0 THEN
    -- pg_net queues the HTTP call asynchronously; failure must not roll back
    -- the in-app notification already being inserted.
    PERFORM net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := v_messages,
      headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,
      timeout_milliseconds := 5000
    );
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Expo push dispatch failed for notification %, SQLSTATE %',NEW.id,SQLSTATE;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.dispatch_expo_push_for_notification() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS notifications_dispatch_expo_push ON public.notifications;
CREATE TRIGGER notifications_dispatch_expo_push
AFTER INSERT ON public.notifications
FOR EACH ROW
EXECUTE FUNCTION public.dispatch_expo_push_for_notification();

-- Keep sender notification creation and the chat-message insert atomic.
