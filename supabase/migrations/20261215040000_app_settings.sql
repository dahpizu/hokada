-- Switches the HOKADA admin can turn on and off from the admin app.
-- Server-only: the API reads and writes them with the service role.

CREATE TABLE IF NOT EXISTS public.app_settings (
  key text PRIMARY KEY CHECK (key IN ('rider_verification_required')),
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users (id) ON DELETE SET NULL
);

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.app_settings FROM anon, authenticated;

-- Rider ID checks start switched off while HOKADA is still testing.
INSERT INTO public.app_settings (key, value)
VALUES ('rider_verification_required', 'false'::jsonb)
ON CONFLICT (key) DO NOTHING;
