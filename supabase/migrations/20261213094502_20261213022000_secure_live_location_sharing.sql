-- Secure, request-scoped live helper location sharing.
-- The mobile client never reads or writes the location tables directly.
CREATE INDEX IF NOT EXISTS location_sessions_request_helper_active_idx
  ON public.location_sessions(request_id, helper_id)
  WHERE stopped_at IS NULL;

CREATE INDEX IF NOT EXISTS location_updates_session_expiry_idx
  ON public.location_updates(session_id, expires_at DESC);

ALTER TABLE public.location_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.location_updates ENABLE ROW LEVEL SECURITY;

-- End sharing automatically when the work is finished, awaiting customer
-- confirmation, or cancelled. The last location remains short-lived only.
CREATE OR REPLACE FUNCTION public.stop_request_live_location_on_terminal_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.status::text IN ('awaiting_confirmation', 'completed', 'cancelled')
     AND OLD.status IS DISTINCT FROM NEW.status THEN
    UPDATE public.location_sessions
       SET stopped_at = COALESCE(stopped_at, pg_catalog.now())
     WHERE request_id = NEW.id AND stopped_at IS NULL;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.stop_request_live_location_on_terminal_status() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS service_request_stop_live_location ON public.service_requests;
CREATE TRIGGER service_request_stop_live_location
AFTER UPDATE OF status ON public.service_requests
FOR EACH ROW
EXECUTE FUNCTION public.stop_request_live_location_on_terminal_status();

-- Delete expired GPS points every five minutes. Location sessions retain only
-- consent and lifecycle metadata; old coordinate rows are removed.
DO $schedule$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.unschedule(jobid)
      FROM cron.job
     WHERE jobname = 'neighbourhood-help-location-retention';
    PERFORM cron.schedule(
      'neighbourhood-help-location-retention',
      '*/5 * * * *',
      'DELETE FROM public.location_updates WHERE expires_at <= pg_catalog.now()'
    );
  END IF;
END;
$schedule$;
