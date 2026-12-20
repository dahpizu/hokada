-- Tips, promo codes and refer-a-friend.
--
-- * Tips: after delivery the customer can tip the rider (Hokada Change or
--   card). 100% goes to the rider: deliveries.tip_amount counts in the
--   rider's earnings once tip_status = 'paid'.
-- * Discounts (a promo code, a friend's code, or a referral reward) come off
--   the delivery and service fees only, never the grocery money. HOKADA pays
--   for them; the rider's share is unchanged. deliveries.discount_kobo is set
--   by the API when the order is created.
-- * Referral rewards are credits for a future order (not withdrawable cash),
--   so fake accounts can't be turned into money.
-- All new tables are server-only (RLS on, no grants to anon/authenticated).

ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS tip_amount numeric(12, 2) NOT NULL DEFAULT 0
    CHECK (tip_amount >= 0 AND tip_amount <= 20000),
  ADD COLUMN IF NOT EXISTS tip_status text NOT NULL DEFAULT 'none'
    CHECK (tip_status IN ('none', 'pending', 'paid')),
  ADD COLUMN IF NOT EXISTS tip_reference text,
  ADD COLUMN IF NOT EXISTS tip_pending_kobo bigint,
  ADD COLUMN IF NOT EXISTS tip_paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS discount_kobo bigint NOT NULL DEFAULT 0
    CHECK (discount_kobo >= 0),
  ADD COLUMN IF NOT EXISTS discount_label text;

CREATE UNIQUE INDEX IF NOT EXISTS deliveries_tip_reference_key
  ON public.deliveries (tip_reference) WHERE tip_reference IS NOT NULL;

GRANT SELECT (tip_amount, tip_status, discount_kobo, discount_label)
  ON TABLE public.deliveries TO authenticated;

-- Tip from Hokada Change.
ALTER TABLE public.wallet_transactions DROP CONSTRAINT IF EXISTS wallet_transactions_kind_check;
ALTER TABLE public.wallet_transactions ADD CONSTRAINT wallet_transactions_kind_check
  CHECK (kind IN ('errand_change', 'payment', 'refund', 'card_refund', 'withdrawal',
                  'withdrawal_returned', 'adjustment', 'cancellation_fee', 'tip'));

-- Promo codes, made in Admin.
CREATE TABLE IF NOT EXISTS public.promo_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{3,20}$'),
  amount_kobo bigint NOT NULL CHECK (amount_kobo >= 10000 AND amount_kobo <= 1000000),
  max_uses integer CHECK (max_uses IS NULL OR max_uses > 0),
  first_order_only boolean NOT NULL DEFAULT false,
  expires_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One use per customer per code. A cancelled order gives the use back
-- (released_at set).
CREATE TABLE IF NOT EXISTS public.promo_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  promo_id uuid NOT NULL REFERENCES public.promo_codes (id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  delivery_id uuid REFERENCES public.deliveries (id) ON DELETE SET NULL,
  amount_kobo bigint NOT NULL,
  released_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS promo_redemptions_one_per_customer
  ON public.promo_redemptions (promo_id, customer_id) WHERE released_at IS NULL;

-- Each customer's own code to share.
CREATE TABLE IF NOT EXISTS public.referral_codes (
  customer_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{5,12}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- A friend used someone's code on their first order. When that order is
-- delivered, the person who invited them gets a credit.
CREATE TABLE IF NOT EXISTS public.referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  referred_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  delivery_id uuid REFERENCES public.deliveries (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'rewarded', 'released')),
  rewarded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (referrer_id <> referred_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS referrals_one_per_friend
  ON public.referrals (referred_id) WHERE status <> 'released';

-- Credits for a future order (referral rewards). Used automatically.
CREATE TABLE IF NOT EXISTS public.customer_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  amount_kobo bigint NOT NULL CHECK (amount_kobo > 0),
  reason text NOT NULL,
  referral_id uuid UNIQUE REFERENCES public.referrals (id) ON DELETE SET NULL,
  used_delivery_id uuid REFERENCES public.deliveries (id) ON DELETE SET NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_credits_unused
  ON public.customer_credits (customer_id) WHERE used_at IS NULL;

ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_credits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.promo_codes, public.promo_redemptions, public.referral_codes,
  public.referrals, public.customer_credits FROM anon, authenticated;

-- Hokada Change pays only what's left after the discount.
CREATE OR REPLACE FUNCTION public.pay_with_wallet(p_delivery_id uuid, p_customer_id uuid)
RETURNS TABLE (wallet_kobo bigint, remaining_kobo bigint, fully_paid boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  d record;
  is_errand boolean;
  at_booking boolean;
  total_kobo bigint;
  balance bigint;
  use_kobo bigint;
BEGIN
  SELECT id, customer_id, delivery_kind, status, payment_status, delivery_fee,
         goods_budget, service_fee, wallet_paid_kobo, discount_kobo
    INTO d
    FROM public.deliveries
   WHERE id = p_delivery_id
   FOR UPDATE;

  IF NOT FOUND OR d.customer_id IS DISTINCT FROM p_customer_id THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  is_errand := d.delivery_kind = 'errand';
  at_booking := d.status = 'awaiting_payment';
  total_kobo := round((COALESCE(d.delivery_fee, 0)
    + CASE WHEN is_errand THEN COALESCE(d.goods_budget, 0) ELSE 0 END
    + COALESCE(d.service_fee, 0)) * 100) - COALESCE(d.discount_kobo, 0);

  IF d.payment_status <> 'unpaid'
     OR NOT (at_booking OR (NOT is_errand AND d.status = 'arrived_at_dropoff')) THEN
    RAISE EXCEPTION 'This order is not waiting for payment';
  END IF;

  -- Already applied earlier (e.g. the card checkout was abandoned).
  IF d.wallet_paid_kobo > 0 THEN
    RETURN QUERY SELECT d.wallet_paid_kobo, total_kobo - d.wallet_paid_kobo, false;
    RETURN;
  END IF;

  SELECT w.balance_kobo INTO balance
    FROM public.wallets w
   WHERE w.customer_id = p_customer_id
   FOR UPDATE;

  use_kobo := LEAST(COALESCE(balance, 0), total_kobo);
  IF use_kobo < total_kobo AND total_kobo - use_kobo < 10000 THEN
    use_kobo := total_kobo - 10000;
  END IF;

  IF use_kobo <= 0 THEN
    RETURN QUERY SELECT 0::bigint, total_kobo, false;
    RETURN;
  END IF;

  UPDATE public.wallets
     SET balance_kobo = balance_kobo - use_kobo, updated_at = now()
   WHERE customer_id = p_customer_id;

  INSERT INTO public.wallet_transactions (customer_id, delivery_id, amount_kobo, kind, description)
  VALUES (p_customer_id, d.id, -use_kobo, 'payment',
          'Paid for order #' || upper(left(d.id::text, 8)));

  IF use_kobo = total_kobo THEN
    UPDATE public.deliveries
       SET wallet_paid_kobo = use_kobo,
           payment_status = 'paid',
           payment_provider = 'wallet',
           payment_reference = 'wallet_' || d.id::text,
           payment_amount_kobo = NULL,
           paid_at = now(),
           status = CASE WHEN at_booking THEN 'searching' ELSE 'delivered' END,
           updated_at = now()
     WHERE id = d.id;
  ELSE
    UPDATE public.deliveries
       SET wallet_paid_kobo = use_kobo, updated_at = now()
     WHERE id = d.id;
  END IF;

  RETURN QUERY SELECT use_kobo, total_kobo - use_kobo, use_kobo = total_kobo;
END;
$function$;

REVOKE ALL ON FUNCTION public.pay_with_wallet(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pay_with_wallet(uuid, uuid) TO service_role;

-- Tip the rider from Hokada Change, all at once.
CREATE OR REPLACE FUNCTION public.tip_with_wallet(p_delivery_id uuid, p_customer_id uuid, p_amount_kobo bigint)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  d record;
  balance bigint;
BEGIN
  IF p_amount_kobo < 10000 OR p_amount_kobo > 2000000 THEN
    RAISE EXCEPTION 'Tip must be between 100 and 20,000 naira';
  END IF;

  SELECT id, customer_id, status, rider_id, tip_status
    INTO d
    FROM public.deliveries
   WHERE id = p_delivery_id
   FOR UPDATE;

  IF NOT FOUND OR d.customer_id IS DISTINCT FROM p_customer_id THEN
    RAISE EXCEPTION 'Order not found';
  END IF;
  IF d.status <> 'delivered' OR d.rider_id IS NULL THEN
    RAISE EXCEPTION 'You can tip once the order is delivered';
  END IF;
  IF d.tip_status = 'paid' THEN
    RAISE EXCEPTION 'You already tipped for this order';
  END IF;

  SELECT w.balance_kobo INTO balance
    FROM public.wallets w
   WHERE w.customer_id = p_customer_id
   FOR UPDATE;

  IF COALESCE(balance, 0) < p_amount_kobo THEN
    RETURN false;
  END IF;

  UPDATE public.wallets
     SET balance_kobo = balance_kobo - p_amount_kobo, updated_at = now()
   WHERE customer_id = p_customer_id;

  INSERT INTO public.wallet_transactions (customer_id, delivery_id, amount_kobo, kind, description)
  VALUES (p_customer_id, d.id, -p_amount_kobo, 'tip',
          'Tip for your rider, order #' || upper(left(d.id::text, 8)));

  UPDATE public.deliveries
     SET tip_amount = p_amount_kobo / 100.0,
         tip_status = 'paid',
         tip_reference = NULL,
         tip_pending_kobo = NULL,
         tip_paid_at = now()
   WHERE id = d.id;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.tip_with_wallet(uuid, uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tip_with_wallet(uuid, uuid, bigint) TO service_role;
