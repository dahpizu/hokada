-- Who opened the customer and rider apps, for the admin "Visitors" list.
-- Signed-in people are linked to their account; everyone else is an anonymous
-- visitor id kept on their device. No IP addresses or locations are stored.
-- The server writes and reads this (service role only); rows older than
-- 90 days are deleted by the server.

CREATE TABLE IF NOT EXISTS public.app_visits (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  app text NOT NULL CHECK (app IN ('customer', 'rider')),
  visitor_id text NOT NULL CHECK (visitor_id ~ '^[A-Za-z0-9-]{8,64}$'),
  user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  page text CHECK (char_length(page) <= 120),
  device text CHECK (char_length(device) <= 40),
  browser text CHECK (char_length(browser) <= 40),
  source text CHECK (char_length(source) <= 40),
  installed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS app_visits_recent ON public.app_visits (created_at DESC);
CREATE INDEX IF NOT EXISTS app_visits_visitor ON public.app_visits (visitor_id, app, created_at DESC);
CREATE INDEX IF NOT EXISTS app_visits_user ON public.app_visits (user_id) WHERE user_id IS NOT NULL;

ALTER TABLE public.app_visits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.app_visits FROM anon, authenticated;
