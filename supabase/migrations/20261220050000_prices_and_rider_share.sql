-- Prices HOKADA sets in Admin (app_settings key 'pricing'), and the rider's
-- share saved on each delivery: 80% normally, 60% on pet jobs (both can be
-- changed in Admin; the share is fixed on a delivery when it is booked).

ALTER TABLE public.app_settings DROP CONSTRAINT IF EXISTS app_settings_key_check;
ALTER TABLE public.app_settings
  ADD CONSTRAINT app_settings_key_check
  CHECK (key IN ('rider_verification_required', 'rider_level_overrides', 'pet_riders', 'pricing'));

ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS rider_share numeric(4, 3) NOT NULL DEFAULT 0.8
  CHECK (rider_share > 0 AND rider_share <= 1);

GRANT SELECT (rider_share) ON public.deliveries TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_delivery_completion_and_earnings()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  -- Only HOKADA's server sets the rider's share.
  IF auth.uid() IS NOT NULL AND NEW.rider_share IS DISTINCT FROM OLD.rider_share THEN
    RAISE EXCEPTION 'The rider share is set by HOKADA';
  END IF;

  IF NEW.status = 'delivered'
     AND OLD.status IS DISTINCT FROM 'delivered' THEN

    IF OLD.status IS DISTINCT FROM 'arrived_at_dropoff'
       OR NOT (
         OLD.payment_status = 'paid'
         OR (NEW.payment_status = 'paid' AND auth.uid() IS NULL)
       ) THEN
      RAISE EXCEPTION
        'A delivery can only be completed at drop-off after confirmed payment';
    END IF;

    NEW.rider_earnings :=
      ROUND(COALESCE(OLD.delivery_fee, 0) * COALESCE(OLD.rider_share, 0.8));

  ELSIF auth.uid() IS NOT NULL
        AND NEW.rider_earnings IS DISTINCT FROM OLD.rider_earnings THEN

    RAISE EXCEPTION
      'Rider earnings are calculated automatically';
  END IF;

  RETURN NEW;
END;
$function$;

-- Also run the check when someone tries to change the share.
DROP TRIGGER IF EXISTS guard_delivery_completion_and_earnings ON public.deliveries;
CREATE TRIGGER guard_delivery_completion_and_earnings
  BEFORE UPDATE OF status, rider_earnings, rider_share ON public.deliveries
  FOR EACH ROW EXECUTE FUNCTION public.guard_delivery_completion_and_earnings();

-- A customer's own bank account for Hokada Change withdrawals. The bank
-- confirms the name (through Paystack) and it must match their profile
-- name. Server-only: the API reads and writes it with the service role.
CREATE TABLE IF NOT EXISTS public.customer_bank_accounts (
  customer_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  bank_code text NOT NULL,
  bank_name text NOT NULL,
  account_number text NOT NULL CHECK (account_number ~ '^[0-9]{10}$'),
  account_name text NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.customer_bank_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customer_bank_accounts FROM anon, authenticated;

-- Names can be changed once. After a sign-up name has been changed one time
-- (or checked against a bank account), only HOKADA support can change it.
ALTER TABLE public.rider_profiles
  ADD COLUMN IF NOT EXISTS name_changed_at timestamptz;

CREATE OR REPLACE FUNCTION public.protect_customer_locked_name()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  -- auth.uid() is set for app users and empty for the HOKADA server.
  IF auth.uid() IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN
      NEW.name_locked_at := NULL;
    ELSE
      IF NEW.name_locked_at IS DISTINCT FROM OLD.name_locked_at THEN
        RAISE EXCEPTION 'Only HOKADA can change the name lock';
      END IF;
      IF NEW.full_name IS DISTINCT FROM OLD.full_name THEN
        IF OLD.name_locked_at IS NOT NULL THEN
          RAISE EXCEPTION 'To change your name, contact HOKADA support.';
        END IF;
        -- The one change: after this the name is locked.
        IF COALESCE(btrim(OLD.full_name), '') <> '' THEN
          NEW.name_locked_at := now();
        END IF;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
