-- Store opening hours, pictures for stores and grocery items, and gift orders.

-- Opening hours (Lagos time). open_24h stores are always available.
-- The 8am–9pm default is a placeholder: set each store's real hours in Admin → Shops.
ALTER TABLE public.supermarkets
  ADD COLUMN IF NOT EXISTS opens_at time NOT NULL DEFAULT '08:00',
  ADD COLUMN IF NOT EXISTS closes_at time NOT NULL DEFAULT '21:00',
  ADD COLUMN IF NOT EXISTS open_24h boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'supermarket'
    CHECK (kind IN ('supermarket', 'restaurant', 'bakery')),
  ADD COLUMN IF NOT EXISTS image_url text
    CHECK (image_url IS NULL OR (image_url ~ '^https://' AND char_length(image_url) <= 500));

ALTER TABLE public.grocery_items
  ADD COLUMN IF NOT EXISTS image_url text
    CHECK (image_url IS NULL OR (image_url ~ '^https://' AND char_length(image_url) <= 500));

-- A gift: the receiver gets the shopping with a short note and no prices.
ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS is_gift boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS gift_message text
    CHECK (gift_message IS NULL OR char_length(gift_message) <= 300);

GRANT SELECT (is_gift, gift_message) ON TABLE public.deliveries TO authenticated;

-- Public pictures for the shop list and price list. Uploads go through the
-- admin API (service role) only; there are no client write policies.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'catalog-images',
  'catalog-images',
  true,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- Adding money to Hokada Change by bank transfer through Paystack. Money is
-- only credited when the sender's name matches the customer's own name;
-- anything else is sent back. Server-only table (no client access).
CREATE TABLE IF NOT EXISTS public.wallet_topups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  reference text NOT NULL UNIQUE CHECK (reference ~ '^hokada_topup_[a-z0-9_]{8,60}$'),
  amount_kobo bigint NOT NULL CHECK (amount_kobo >= 50000 AND amount_kobo <= 20000000),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'credited', 'refunding', 'refunded', 'refund_failed', 'abandoned')),
  sender_name text,
  sender_bank text,
  sender_account_last4 text,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz
);

CREATE INDEX IF NOT EXISTS wallet_topups_customer_idx ON public.wallet_topups (customer_id, created_at DESC);
ALTER TABLE public.wallet_topups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.wallet_topups FROM anon, authenticated;

ALTER TABLE public.wallet_transactions DROP CONSTRAINT IF EXISTS wallet_transactions_kind_check;
ALTER TABLE public.wallet_transactions ADD CONSTRAINT wallet_transactions_kind_check
  CHECK (kind IN ('errand_change', 'payment', 'refund', 'card_refund', 'withdrawal',
                  'withdrawal_returned', 'adjustment', 'cancellation_fee', 'tip', 'topup'));

-- Credits a checked top-up once (the API decides the name matches first).
CREATE OR REPLACE FUNCTION public.credit_wallet_topup(p_reference text, p_sender_name text, p_sender_bank text, p_last4 text)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  t record;
BEGIN
  SELECT id, customer_id, amount_kobo, status INTO t
    FROM public.wallet_topups WHERE reference = p_reference FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Top-up not found';
  END IF;
  IF t.status <> 'pending' THEN
    RETURN 0;
  END IF;

  UPDATE public.wallet_topups
     SET status = 'credited', sender_name = p_sender_name, sender_bank = p_sender_bank,
         sender_account_last4 = p_last4, settled_at = now()
   WHERE id = t.id;

  INSERT INTO public.wallets (customer_id, balance_kobo)
  VALUES (t.customer_id, t.amount_kobo)
  ON CONFLICT (customer_id) DO UPDATE
    SET balance_kobo = public.wallets.balance_kobo + EXCLUDED.balance_kobo,
        updated_at = now();

  INSERT INTO public.wallet_transactions (customer_id, amount_kobo, kind, description)
  VALUES (t.customer_id, t.amount_kobo, 'topup', 'Added by bank transfer');

  RETURN t.amount_kobo;
END;
$function$;

REVOKE ALL ON FUNCTION public.credit_wallet_topup(text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_wallet_topup(text, text, text, text) TO service_role;
