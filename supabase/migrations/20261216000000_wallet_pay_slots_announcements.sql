-- 1. Pay for orders (fully or partly) with Hokada Change.
-- 2. Delivery time slots: Express now, or cheaper scheduled windows that
--    riders can group together.
-- 3. Announcements from HOKADA admins to customers and riders.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS wallet_paid_kobo bigint NOT NULL DEFAULT 0 CHECK (wallet_paid_kobo >= 0),
  ADD COLUMN IF NOT EXISTS wallet_refunded boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS scheduled_start timestamptz,
  ADD COLUMN IF NOT EXISTS scheduled_end timestamptz,
  ADD COLUMN IF NOT EXISTS riders_notified_at timestamptz;

ALTER TABLE public.deliveries DROP CONSTRAINT IF EXISTS deliveries_payment_provider_check;
ALTER TABLE public.deliveries ADD CONSTRAINT deliveries_payment_provider_check
  CHECK (payment_provider IS NULL OR payment_provider IN ('paystack', 'wallet'));

GRANT SELECT (wallet_paid_kobo, scheduled_start, scheduled_end) ON TABLE public.deliveries TO authenticated;

-- Scheduled jobs waiting to be released to riders.
CREATE INDEX IF NOT EXISTS deliveries_scheduled_release_idx
  ON public.deliveries (scheduled_start)
  WHERE riders_notified_at IS NULL AND status = 'searching';

ALTER TABLE public.wallet_transactions DROP CONSTRAINT IF EXISTS wallet_transactions_kind_check;
ALTER TABLE public.wallet_transactions ADD CONSTRAINT wallet_transactions_kind_check
  CHECK (kind IN ('errand_change', 'payment', 'refund', 'adjustment'));

-- ---------------------------------------------------------------------------
-- Pay with Hokada Change. Called by the API (service role) only.
-- Takes as much of the order as the wallet covers, at most once per order.
-- If it covers everything the order is paid; otherwise the API charges the
-- rest by card. Paystack needs at least ₦100, so a card remainder is never
-- smaller than that.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pay_with_wallet(p_delivery_id uuid, p_customer_id uuid)
RETURNS TABLE (wallet_kobo bigint, remaining_kobo bigint, fully_paid boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  d record;
  is_errand boolean;
  total_kobo bigint;
  balance bigint;
  use_kobo bigint;
BEGIN
  SELECT id, customer_id, delivery_kind, status, payment_status, delivery_fee,
         goods_budget, wallet_paid_kobo
    INTO d
    FROM public.deliveries
   WHERE id = p_delivery_id
   FOR UPDATE;

  IF NOT FOUND OR d.customer_id IS DISTINCT FROM p_customer_id THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  is_errand := d.delivery_kind = 'errand';
  total_kobo := round((COALESCE(d.delivery_fee, 0)
    + CASE WHEN is_errand THEN COALESCE(d.goods_budget, 0) ELSE 0 END) * 100);

  IF d.payment_status <> 'unpaid'
     OR (is_errand AND d.status <> 'awaiting_payment')
     OR (NOT is_errand AND d.status <> 'arrived_at_dropoff') THEN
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
           status = CASE WHEN is_errand THEN 'searching' ELSE 'delivered' END,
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

-- ---------------------------------------------------------------------------
-- Any Hokada Change used on an order goes back to the wallet if the order is
-- cancelled, exactly once. (Card payments are refunded by the API.)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.return_wallet_payment_on_cancel()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.status = 'cancelled'
     AND OLD.status IS DISTINCT FROM 'cancelled'
     AND NEW.wallet_paid_kobo > 0
     AND NOT NEW.wallet_refunded THEN
    INSERT INTO public.wallets (customer_id, balance_kobo)
    VALUES (NEW.customer_id, NEW.wallet_paid_kobo)
    ON CONFLICT (customer_id) DO UPDATE
      SET balance_kobo = public.wallets.balance_kobo + EXCLUDED.balance_kobo,
          updated_at = now();

    INSERT INTO public.wallet_transactions (customer_id, delivery_id, amount_kobo, kind, description)
    VALUES (NEW.customer_id, NEW.id, NEW.wallet_paid_kobo, 'refund',
            'Returned from cancelled order #' || upper(left(NEW.id::text, 8)));

    NEW.wallet_refunded := true;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.return_wallet_payment_on_cancel() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zz_return_wallet_payment_on_cancel ON public.deliveries;
CREATE TRIGGER zz_return_wallet_payment_on_cancel
BEFORE UPDATE OF status ON public.deliveries
FOR EACH ROW EXECUTE FUNCTION public.return_wallet_payment_on_cancel();

-- ---------------------------------------------------------------------------
-- Announcements (server-only; the API serves them to the apps)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(title) BETWEEN 3 AND 80),
  body text NOT NULL CHECK (length(body) BETWEEN 3 AND 500),
  audience text NOT NULL CHECK (audience IN ('customers', 'riders', 'everyone')),
  created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  ended_at timestamptz,
  pushed_count integer NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS announcements_active_idx ON public.announcements (expires_at DESC);

ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.announcements FROM anon, authenticated;
