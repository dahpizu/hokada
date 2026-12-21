-- Where riders have been while working, for safety and to follow up on a
-- missing order. Recorded only while a rider is online or on a job (the app
-- can't see them otherwise), at most every few minutes, kept 90 days.
-- Sensitive personal data (NDPA): server and admin only, never the apps.
CREATE TABLE IF NOT EXISTS public.rider_location_pings (
  id bigserial PRIMARY KEY,
  rider_id uuid NOT NULL REFERENCES public.rider_profiles (id) ON DELETE CASCADE,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy real,
  on_job boolean NOT NULL DEFAULT false,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rider_location_pings_rider_time
  ON public.rider_location_pings (rider_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS rider_location_pings_time
  ON public.rider_location_pings (recorded_at);

ALTER TABLE public.rider_location_pings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.rider_location_pings FROM anon, authenticated;
