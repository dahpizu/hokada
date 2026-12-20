-- Face ID / fingerprint sign-in (passkeys). Each row is one device's passkey.
-- Only the public key is stored; the private key never leaves the phone.
-- Server-only: the apps reach it through the HOKADA API.
CREATE TABLE IF NOT EXISTS public.passkeys (
  id text PRIMARY KEY,                       -- credential ID (base64url)
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  public_key text NOT NULL,                  -- base64url COSE public key
  counter bigint NOT NULL DEFAULT 0,
  transports text[] NOT NULL DEFAULT '{}',
  device_name text NOT NULL DEFAULT 'This device',
  app text NOT NULL DEFAULT 'customer' CHECK (app IN ('customer', 'rider')),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);

CREATE INDEX IF NOT EXISTS passkeys_user_id_idx ON public.passkeys (user_id);

ALTER TABLE public.passkeys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.passkeys FROM anon, authenticated;
