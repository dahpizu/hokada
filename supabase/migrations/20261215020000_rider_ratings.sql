-- Customers rate their rider once per delivered order. The rider's average
-- (rider_profiles.rating) and number of ratings are kept up to date by a
-- trigger. Riders with no ratings yet show as "New" in the apps.

ALTER TABLE public.rider_profiles
  ADD COLUMN IF NOT EXISTS rating_count integer NOT NULL DEFAULT 0
    CHECK (rating_count >= 0);

CREATE TABLE IF NOT EXISTS public.delivery_ratings (
  delivery_id uuid PRIMARY KEY REFERENCES public.deliveries (id) ON DELETE CASCADE,
  rider_id uuid NOT NULL REFERENCES public.rider_profiles (id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  stars smallint NOT NULL CHECK (stars BETWEEN 1 AND 5),
  tags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 6),
  comment text CHECK (comment IS NULL OR length(comment) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS delivery_ratings_rider_idx
  ON public.delivery_ratings (rider_id, created_at DESC);

ALTER TABLE public.delivery_ratings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.delivery_ratings FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.refresh_rider_rating()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  target uuid := COALESCE(NEW.rider_id, OLD.rider_id);
BEGIN
  UPDATE public.rider_profiles AS rp
  SET rating = COALESCE(s.average, 5.0),
      rating_count = s.total
  FROM (
    SELECT round(avg(stars)::numeric, 1) AS average, count(*)::integer AS total
    FROM public.delivery_ratings
    WHERE rider_id = target
  ) AS s
  WHERE rp.id = target;
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.refresh_rider_rating() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS refresh_rider_rating ON public.delivery_ratings;
CREATE TRIGGER refresh_rider_rating
AFTER INSERT OR UPDATE OR DELETE ON public.delivery_ratings
FOR EACH ROW
EXECUTE FUNCTION public.refresh_rider_rating();
