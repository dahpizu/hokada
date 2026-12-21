-- Instant rider withdrawals: a rider sends their earnings to their own
-- (bank-checked) account any time, and HOKADA pays it through Paystack.
--   sending  Paystack is sending it
--   paid     the money reached the rider's bank
--   failed   it didn't go through; the money is back in the rider's earnings
--   review   waiting for an admin (over the daily amount, or Paystack refused)
-- Amounts are whole naira. Only the server reads or writes this table.

-- Paystack needs the bank's code (not just its name) to send money.
ALTER TABLE public.rider_profiles ADD COLUMN IF NOT EXISTS bank_code text;

CREATE TABLE IF NOT EXISTS public.rider_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_id uuid NOT NULL REFERENCES public.rider_profiles (id) ON DELETE CASCADE,
  amount integer NOT NULL CHECK (amount BETWEEN 1 AND 10000000),
  status text NOT NULL CHECK (status IN ('sending', 'paid', 'failed', 'review')),
  reference text NOT NULL UNIQUE,
  bank_code text,
  bank_name text NOT NULL,
  account_number text NOT NULL,
  account_name text,
  transfer_code text,
  reason text CHECK (reason IS NULL OR length(reason) <= 300),
  handled_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);

CREATE INDEX IF NOT EXISTS rider_withdrawals_rider_idx
  ON public.rider_withdrawals (rider_id, created_at DESC);
CREATE INDEX IF NOT EXISTS rider_withdrawals_open_idx
  ON public.rider_withdrawals (status) WHERE status IN ('sending', 'review');

-- One withdrawal on its way at a time per rider, so a double tap can't send twice.
CREATE UNIQUE INDEX IF NOT EXISTS rider_withdrawals_one_open
  ON public.rider_withdrawals (rider_id) WHERE status IN ('sending', 'review');

ALTER TABLE public.rider_withdrawals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.rider_withdrawals FROM anon, authenticated;
