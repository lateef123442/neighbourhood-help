BEGIN;

-- GPS coordinates remain scoped to a helper's explicitly consented service request.
-- Retain each point for at most 24 hours so staff can review a recent route after
-- completion/complaint resolution. The scheduled expiry job still deletes points.
UPDATE public.location_updates
   SET expires_at = recorded_at + interval '24 hours'
 WHERE recorded_at >= now() - interval '24 hours'
   AND expires_at < recorded_at + interval '24 hours';

COMMENT ON TABLE public.location_sessions IS
  'Consent and lifecycle metadata for helper GPS sharing, scoped to one service request.';
COMMENT ON TABLE public.location_updates IS
  'Request-scoped helper GPS breadcrumb points. Each point expires 24 hours after recording and is removed by the scheduled retention job. Never use this table for background or general-purpose user tracking.';

COMMIT;
