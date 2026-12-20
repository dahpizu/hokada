-- Riders invite riders and customers.
--
-- * Every rider shares their own code (the same referral_codes table).
-- * A new customer uses a rider's code on their first order: once it's
--   delivered, the rider earns a bonus (instead of a discount credit).
-- * A new rider enters a rider's code before they're approved: once HOKADA
--   approves them, the rider who invited them earns a bonus.
-- * Bonuses build up as "Rider Change". The rider asks to withdraw it to
--   their checked bank account; an admin pays it (or rejects it, and the
--   money goes back). Server-only tables.

ALTER TABLE public.referrals
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'customer'
    CHECK (kind IN ('customer', 'rider'));

-- One customer invite and one rider invite per person.
DROP INDEX IF EXISTS public.referrals_one_per_friend;
CREATE UNIQUE INDEX IF NOT EXISTS referrals_one_per_friend
  ON public.referrals (referred_id, kind) WHERE status <> 'released';

CREATE TABLE IF NOT EXISTS public.rider_bonuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  amount_kobo bigint NOT NULL CHECK (amount_kobo > 0),
  reason text NOT NULL,
  referral_id uuid UNIQUE REFERENCES public.referrals (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rider_bonuses_rider ON public.rider_bonuses (rider_id);

CREATE TABLE IF NOT EXISTS public.rider_bonus_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  amount_kobo bigint NOT NULL CHECK (amount_kobo > 0),
  bank_name text NOT NULL,
  account_number text NOT NULL,
  account_name text NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'paid', 'rejected')),
  admin_note text,
  handled_by uuid,
  handled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS rider_bonus_withdrawals_one_open
  ON public.rider_bonus_withdrawals (rider_id) WHERE status = 'requested';

ALTER TABLE public.rider_bonuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rider_bonus_withdrawals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.rider_bonuses, public.rider_bonus_withdrawals FROM anon, authenticated;

-- Rider Change available: bonuses minus withdrawals asked for or paid.
CREATE OR REPLACE FUNCTION public.rider_bonus_balance(p_rider_id uuid)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE((SELECT sum(amount_kobo) FROM public.rider_bonuses WHERE rider_id = p_rider_id), 0)
       - COALESCE((SELECT sum(amount_kobo) FROM public.rider_bonus_withdrawals
                     WHERE rider_id = p_rider_id AND status IN ('requested', 'paid')), 0);
$function$;

-- Ask to withdraw: checked under a lock so it can't be asked for twice.
CREATE OR REPLACE FUNCTION public.request_rider_bonus_withdrawal(
  p_rider_id uuid,
  p_amount_kobo bigint,
  p_bank_name text,
  p_account_number text,
  p_account_name text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  new_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('rider_bonus:' || p_rider_id::text));
  IF p_amount_kobo <= 0 OR public.rider_bonus_balance(p_rider_id) < p_amount_kobo THEN
    RAISE EXCEPTION 'Not enough Rider Change';
  END IF;
  IF EXISTS (SELECT 1 FROM public.rider_bonus_withdrawals WHERE rider_id = p_rider_id AND status = 'requested') THEN
    RAISE EXCEPTION 'A withdrawal is already being processed';
  END IF;
  INSERT INTO public.rider_bonus_withdrawals (rider_id, amount_kobo, bank_name, account_number, account_name)
  VALUES (p_rider_id, p_amount_kobo, trim(p_bank_name), p_account_number, trim(p_account_name))
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$function$;

-- Admin decides: paid (money sent) or rejected (it counts in the balance again).
CREATE OR REPLACE FUNCTION public.settle_rider_bonus_withdrawal(
  p_withdrawal_id uuid,
  p_status text,
  p_admin_id uuid,
  p_note text
)
RETURNS public.rider_bonus_withdrawals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  w public.rider_bonus_withdrawals;
BEGIN
  IF p_status NOT IN ('paid', 'rejected') THEN
    RAISE EXCEPTION 'Choose paid or rejected';
  END IF;
  SELECT * INTO w FROM public.rider_bonus_withdrawals WHERE id = p_withdrawal_id FOR UPDATE;
  IF NOT FOUND OR w.status <> 'requested' THEN
    RAISE EXCEPTION 'This withdrawal has already been handled';
  END IF;
  UPDATE public.rider_bonus_withdrawals
     SET status = p_status, handled_by = p_admin_id, handled_at = now(),
         admin_note = nullif(trim(coalesce(p_note, '')), '')
   WHERE id = w.id
  RETURNING * INTO w;
  RETURN w;
END;
$function$;

REVOKE ALL ON FUNCTION public.rider_bonus_balance(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.request_rider_bonus_withdrawal(uuid, bigint, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_rider_bonus_withdrawal(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rider_bonus_balance(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.request_rider_bonus_withdrawal(uuid, bigint, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_rider_bonus_withdrawal(uuid, text, uuid, text) TO service_role;
