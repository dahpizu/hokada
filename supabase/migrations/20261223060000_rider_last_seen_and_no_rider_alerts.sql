-- Missed orders: know which riders really have the app open, and follow up
-- on jobs nobody has taken.
--
-- * rider_profiles.last_seen_at: when the rider app last checked in with the
--   server (it does every few seconds while open). An "online" rider who
--   hasn't opened the app for hours is switched offline.
-- * deliveries.rider_reminded_at: set once riders got the louder "still
--   waiting" reminder for a job nobody took after 5 minutes.
-- * deliveries.admin_no_rider_at: set once HOKADA admins were told a job
--   has waited 10 minutes with no rider, so they can phone one.

ALTER TABLE public.rider_profiles
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;

ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS rider_reminded_at timestamptz,
  ADD COLUMN IF NOT EXISTS admin_no_rider_at timestamptz;

-- Start everyone's clock now, so nobody is switched offline the moment this ships.
UPDATE public.rider_profiles SET last_seen_at = now() WHERE last_seen_at IS NULL;
