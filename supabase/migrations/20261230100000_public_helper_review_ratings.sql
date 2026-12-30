-- Keep the helper's public rating in sync with approved reviews only.
-- Pending, rejected and hidden reviews never affect the displayed score.

CREATE OR REPLACE FUNCTION public.sync_helper_profile_review_rating(p_helper_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  UPDATE public.helper_profiles AS hp
     SET rating_count = stats.rating_count,
         rating_average = stats.rating_average,
         updated_at = pg_catalog.now()
    FROM (
      SELECT
        pg_catalog.count(*)::integer AS rating_count,
        COALESCE(pg_catalog.round(pg_catalog.avg(r.rating)::numeric, 2), 0::numeric)::numeric(3,2) AS rating_average
      FROM public.reviews AS r
      WHERE r.helper_id = p_helper_id
        AND r.moderation_state = 'approved'
    ) AS stats
   WHERE hp.user_id = p_helper_id;
$function$;

CREATE OR REPLACE FUNCTION public.handle_helper_review_rating_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_previous_helper_id uuid;
  v_next_helper_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_previous_helper_id := OLD.helper_id;
  ELSIF TG_OP = 'UPDATE' THEN
    v_previous_helper_id := OLD.helper_id;
    v_next_helper_id := NEW.helper_id;
  ELSE
    v_next_helper_id := NEW.helper_id;
  END IF;

  IF v_previous_helper_id IS NOT NULL THEN
    PERFORM public.sync_helper_profile_review_rating(v_previous_helper_id);
  END IF;
  IF v_next_helper_id IS NOT NULL AND v_next_helper_id IS DISTINCT FROM v_previous_helper_id THEN
    PERFORM public.sync_helper_profile_review_rating(v_next_helper_id);
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_helper_profile_review_rating(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_helper_review_rating_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS reviews_sync_helper_profile_rating ON public.reviews;
CREATE TRIGGER reviews_sync_helper_profile_rating
AFTER INSERT OR UPDATE OR DELETE ON public.reviews
FOR EACH ROW EXECUTE FUNCTION public.handle_helper_review_rating_change();

-- Correct any previously stored totals using only public, approved reviews.
UPDATE public.helper_profiles AS hp
   SET rating_count = stats.rating_count,
       rating_average = stats.rating_average,
       updated_at = pg_catalog.now()
  FROM (
    SELECT
      hp2.user_id,
      pg_catalog.count(r.id)::integer AS rating_count,
      COALESCE(pg_catalog.round(pg_catalog.avg(r.rating)::numeric, 2), 0::numeric)::numeric(3,2) AS rating_average
    FROM public.helper_profiles AS hp2
    LEFT JOIN public.reviews AS r
      ON r.helper_id = hp2.user_id
     AND r.moderation_state = 'approved'
    GROUP BY hp2.user_id
  ) AS stats
 WHERE hp.user_id = stats.user_id;
