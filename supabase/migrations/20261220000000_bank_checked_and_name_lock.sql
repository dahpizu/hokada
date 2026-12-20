-- Bank accounts confirmed by the bank, and names that can't be changed once
-- they've been used to check a bank account.
--
-- * rider_profiles.bank_checked_at: when the bank (through Paystack)
--   confirmed the rider's payout account is in their name. Set by the API
--   only. Accounts saved before the check have it empty and count as not
--   confirmed. Riders can't write rider_profiles at all (server only).
-- * customer_profiles.name_locked_at: set by the API when a customer's name
--   has been checked against a bank account (first withdrawal). After that
--   the customer can no longer change their name themselves; HOKADA support
--   can. Customers can't set or clear the lock either.

ALTER TABLE public.rider_profiles
  ADD COLUMN IF NOT EXISTS bank_checked_at timestamptz;

ALTER TABLE public.customer_profiles
  ADD COLUMN IF NOT EXISTS name_locked_at timestamptz;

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
      IF OLD.name_locked_at IS NOT NULL
         AND NEW.full_name IS DISTINCT FROM OLD.full_name THEN
        RAISE EXCEPTION 'To change your name, contact HOKADA support.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_customer_locked_name() FROM PUBLIC;
GRANT ALL ON FUNCTION public.protect_customer_locked_name() TO service_role;

DROP TRIGGER IF EXISTS protect_customer_locked_name ON public.customer_profiles;
CREATE TRIGGER protect_customer_locked_name
  BEFORE INSERT OR UPDATE ON public.customer_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_customer_locked_name();
