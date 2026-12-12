-- Migration 0021: explicit SMS consent and verified-phone queue.
BEGIN;
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS sms_request_updates boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sms_routine_reminders boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.sms_delivery_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','sent','suppressed','failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 10),
  available_at timestamp with time zone NOT NULL DEFAULT now(),
  locked_at timestamp with time zone,
  provider_message_sid text,
  last_error_code text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  sent_at timestamp with time zone,
  CONSTRAINT sms_delivery_outbox_notification_unique UNIQUE(notification_id)
);
CREATE INDEX IF NOT EXISTS sms_delivery_outbox_ready_idx
  ON public.sms_delivery_outbox(status,available_at,created_at)
  WHERE status IN ('pending','failed');
CREATE INDEX IF NOT EXISTS sms_delivery_outbox_user_idx
  ON public.sms_delivery_outbox(user_id,created_at DESC);
ALTER TABLE public.sms_delivery_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sms_delivery_outbox FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON TABLE public.sms_delivery_outbox TO service_role;

CREATE OR REPLACE FUNCTION public.enqueue_opted_in_sms_for_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_opted_in boolean := false;
BEGIN
  IF NEW.kind LIKE 'routine.%' THEN
    SELECT COALESCE(np.sms_routine_reminders,false) INTO v_opted_in
      FROM public.notification_preferences np WHERE np.user_id=NEW.user_id;
  ELSIF NEW.kind LIKE 'request.%' OR NEW.kind LIKE 'helper.offer%' THEN
    SELECT COALESCE(np.sms_request_updates,false) INTO v_opted_in
      FROM public.notification_preferences np WHERE np.user_id=NEW.user_id;
  ELSE
    RETURN NEW;
  END IF;

  IF COALESCE(v_opted_in,false) AND EXISTS (
    SELECT 1 FROM public.users u
     WHERE u.id=NEW.user_id AND u.deleted_at IS NULL
       AND u.status='active'::public.account_status
       AND u.phone_e164 IS NOT NULL AND u.phone_verified_at IS NOT NULL
  ) THEN
    INSERT INTO public.sms_delivery_outbox(notification_id,user_id)
    VALUES(NEW.id,NEW.user_id)
    ON CONFLICT(notification_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS notifications_enqueue_opted_in_sms ON public.notifications;
CREATE TRIGGER notifications_enqueue_opted_in_sms
AFTER INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION public.enqueue_opted_in_sms_for_notification();
REVOKE ALL ON FUNCTION public.enqueue_opted_in_sms_for_notification() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_opted_in_sms_for_notification() TO service_role;
COMMIT;
