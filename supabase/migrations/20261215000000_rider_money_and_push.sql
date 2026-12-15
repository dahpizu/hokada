-- Rider money: grocery money sent to riders, weekly payouts, bank details.
-- Push notifications: one row per device that turned notifications on.
-- Both are server-only (service role); the apps reach them through the API.

-- ---------------------------------------------------------------------------
-- Grocery money ("float") that HOKADA sends a rider for one errand, in naira.
-- ---------------------------------------------------------------------------
ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS float_sent integer
    CHECK (float_sent IS NULL OR float_sent BETWEEN 1 AND 1000000),
  ADD COLUMN IF NOT EXISTS float_sent_at timestamptz;

-- ---------------------------------------------------------------------------
-- Where to send a rider's money. Riders can already read only their own
-- profile row, so these stay private to the rider and the server.
-- ---------------------------------------------------------------------------
ALTER TABLE public.rider_profiles
  ADD COLUMN IF NOT EXISTS bank_name text
    CHECK (bank_name IS NULL OR length(trim(bank_name)) BETWEEN 2 AND 80),
  ADD COLUMN IF NOT EXISTS account_number text
    CHECK (account_number IS NULL OR account_number ~ '^[0-9]{10}$'),
  ADD COLUMN IF NOT EXISTS account_name text
    CHECK (account_name IS NULL OR length(trim(account_name)) BETWEEN 2 AND 120);

-- ---------------------------------------------------------------------------
-- Money that moved between HOKADA and a rider outside an order:
--   payout          HOKADA paid the rider their earnings
--   float_returned  the rider sent back unspent grocery money
-- Amounts are whole naira.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rider_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_id uuid NOT NULL REFERENCES public.rider_profiles (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('payout', 'float_returned')),
  amount integer NOT NULL CHECK (amount BETWEEN 1 AND 10000000),
  note text CHECK (note IS NULL OR length(note) <= 200),
  created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rider_payments_rider_idx
  ON public.rider_payments (rider_id, created_at DESC);

ALTER TABLE public.rider_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.rider_payments FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- Web push subscriptions.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  app text NOT NULL CHECK (app IN ('customer', 'rider', 'admin')),
  endpoint text NOT NULL CHECK (endpoint ~ '^https://' AND length(endpoint) <= 1000),
  p256dh text NOT NULL CHECK (length(p256dh) <= 200),
  auth text NOT NULL CHECK (length(auth) <= 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- The customer, rider and admin apps share one service worker, so one
  -- phone has one endpoint that may be subscribed for several apps.
  UNIQUE (endpoint, app)
);

CREATE INDEX IF NOT EXISTS push_subscriptions_user_app_idx
  ON public.push_subscriptions (user_id, app);
CREATE INDEX IF NOT EXISTS push_subscriptions_app_idx
  ON public.push_subscriptions (app);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.push_subscriptions FROM anon, authenticated;
