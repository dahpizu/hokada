-- Refunds go to Hokada Change (instant), and customers can withdraw their
-- Hokada Change to a bank account. HOKADA pays withdrawals by bank transfer
-- from the admin app, like rider payouts.

ALTER TABLE public.wallet_transactions DROP CONSTRAINT IF EXISTS wallet_transactions_kind_check;
ALTER TABLE public.wallet_transactions ADD CONSTRAINT wallet_transactions_kind_check
  CHECK (kind IN ('errand_change', 'payment', 'refund', 'card_refund', 'withdrawal', 'withdrawal_returned', 'adjustment'));

-- The card part of a cancelled order can only be credited once.
CREATE UNIQUE INDEX IF NOT EXISTS wallet_transactions_one_card_refund_per_order
  ON public.wallet_transactions (delivery_id)
  WHERE kind = 'card_refund';

-- ---------------------------------------------------------------------------
-- Credit what a cancelled, paid order took by card/transfer to Hokada Change.
-- The Hokada Change part already returns through the cancel trigger.
-- Called by the API (service role) only. Returns the kobo credited.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.credit_card_refund_to_wallet(p_delivery_id uuid)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  d record;
  card_kobo bigint;
BEGIN
  SELECT id, customer_id, status, payment_status, payment_provider,
         payment_amount_kobo, wallet_paid_kobo, refund_status
    INTO d
    FROM public.deliveries
   WHERE id = p_delivery_id
   FOR UPDATE;

  IF NOT FOUND OR d.status <> 'cancelled' OR d.payment_status <> 'paid' THEN
    RAISE EXCEPTION 'Only a cancelled, paid order can be refunded to Hokada Change';
  END IF;

  IF d.refund_status IN ('credited', 'refunded') THEN
    RETURN 0;
  END IF;

  card_kobo := CASE WHEN d.payment_provider = 'paystack' THEN coalesce(d.payment_amount_kobo, 0) ELSE 0 END;

  IF card_kobo > 0 THEN
    INSERT INTO public.wallets (customer_id, balance_kobo)
    VALUES (d.customer_id, card_kobo)
    ON CONFLICT (customer_id) DO UPDATE
      SET balance_kobo = public.wallets.balance_kobo + EXCLUDED.balance_kobo,
          updated_at = now();

    INSERT INTO public.wallet_transactions (customer_id, delivery_id, amount_kobo, kind, description)
    VALUES (d.customer_id, d.id, card_kobo, 'card_refund',
            'Refund for cancelled order #' || upper(left(d.id::text, 8)));
  END IF;

  -- refund_amount_kobo = everything that went back to Hokada Change.
  UPDATE public.deliveries
     SET refund_status = 'credited',
         refund_amount_kobo = card_kobo + coalesce(d.wallet_paid_kobo, 0)
   WHERE id = d.id;

  RETURN card_kobo;
END;
$function$;

REVOKE ALL ON FUNCTION public.credit_card_refund_to_wallet(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_card_refund_to_wallet(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- Withdrawals (server-only table; the API serves it)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wallet_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  amount_kobo bigint NOT NULL CHECK (amount_kobo >= 50000),
  bank_name text NOT NULL CHECK (length(trim(bank_name)) BETWEEN 2 AND 80),
  account_number text NOT NULL CHECK (account_number ~ '^[0-9]{10}$'),
  account_name text NOT NULL CHECK (length(trim(account_name)) BETWEEN 2 AND 120),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'paid', 'rejected')),
  admin_note text CHECK (admin_note IS NULL OR length(admin_note) <= 300),
  handled_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  handled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One open request per customer at a time.
CREATE UNIQUE INDEX IF NOT EXISTS wallet_withdrawals_one_open_per_customer
  ON public.wallet_withdrawals (customer_id)
  WHERE status = 'requested';

CREATE INDEX IF NOT EXISTS wallet_withdrawals_status_idx
  ON public.wallet_withdrawals (status, created_at);

ALTER TABLE public.wallet_withdrawals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.wallet_withdrawals FROM anon, authenticated;

-- Take the money out of Hokada Change when the request is made, so it can't
-- be spent twice. Returns the new withdrawal's id.
CREATE OR REPLACE FUNCTION public.request_wallet_withdrawal(
  p_customer_id uuid,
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
  balance bigint;
  new_id uuid;
BEGIN
  SELECT balance_kobo INTO balance
    FROM public.wallets
   WHERE customer_id = p_customer_id
   FOR UPDATE;

  IF NOT FOUND OR balance < p_amount_kobo THEN
    RAISE EXCEPTION 'Not enough Hokada Change';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.wallet_withdrawals
     WHERE customer_id = p_customer_id AND status = 'requested'
  ) THEN
    RAISE EXCEPTION 'A withdrawal is already being processed';
  END IF;

  INSERT INTO public.wallet_withdrawals (customer_id, amount_kobo, bank_name, account_number, account_name)
  VALUES (p_customer_id, p_amount_kobo, trim(p_bank_name), p_account_number, trim(p_account_name))
  RETURNING id INTO new_id;

  UPDATE public.wallets
     SET balance_kobo = balance_kobo - p_amount_kobo, updated_at = now()
   WHERE customer_id = p_customer_id;

  INSERT INTO public.wallet_transactions (customer_id, amount_kobo, kind, description)
  VALUES (p_customer_id, -p_amount_kobo, 'withdrawal', 'Withdrawal to ' || trim(p_bank_name));

  RETURN new_id;
END;
$function$;

-- Admin decides: paid (money sent) or rejected (money goes back to Change).
CREATE OR REPLACE FUNCTION public.settle_wallet_withdrawal(
  p_withdrawal_id uuid,
  p_status text,
  p_admin_id uuid,
  p_note text
)
RETURNS public.wallet_withdrawals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  w public.wallet_withdrawals;
BEGIN
  IF p_status NOT IN ('paid', 'rejected') THEN
    RAISE EXCEPTION 'Choose paid or rejected';
  END IF;

  SELECT * INTO w FROM public.wallet_withdrawals WHERE id = p_withdrawal_id FOR UPDATE;
  IF NOT FOUND OR w.status <> 'requested' THEN
    RAISE EXCEPTION 'This withdrawal has already been handled';
  END IF;

  UPDATE public.wallet_withdrawals
     SET status = p_status, handled_by = p_admin_id, handled_at = now(),
         admin_note = nullif(trim(coalesce(p_note, '')), '')
   WHERE id = w.id
  RETURNING * INTO w;

  IF p_status = 'rejected' THEN
    UPDATE public.wallets
       SET balance_kobo = balance_kobo + w.amount_kobo, updated_at = now()
     WHERE customer_id = w.customer_id;

    INSERT INTO public.wallet_transactions (customer_id, amount_kobo, kind, description)
    VALUES (w.customer_id, w.amount_kobo, 'withdrawal_returned', 'Withdrawal not sent, money returned');
  END IF;

  RETURN w;
END;
$function$;

REVOKE ALL ON FUNCTION public.request_wallet_withdrawal(uuid, bigint, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_wallet_withdrawal(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_wallet_withdrawal(uuid, bigint, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_wallet_withdrawal(uuid, text, uuid, text) TO service_role;
