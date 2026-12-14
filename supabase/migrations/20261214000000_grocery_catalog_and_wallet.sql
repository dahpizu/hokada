-- Grocery price list + Hokada Change wallet.
--
-- Customers build their basket from a price list of common groceries
-- (estimated Lagos supermarket prices, editable by admins). They prepay the
-- estimated total plus a small price buffer. Whatever the rider does not
-- spend is credited to the customer's Hokada Change wallet after delivery.

-- ---------------------------------------------------------------------------
-- Grocery price list
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.grocery_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  size text NOT NULL DEFAULT '' CHECK (length(size) <= 60),
  category text NOT NULL CHECK (length(trim(category)) BETWEEN 1 AND 60),
  estimated_price integer NOT NULL CHECK (estimated_price BETWEEN 50 AND 500000),
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (name, size)
);

ALTER TABLE public.grocery_items ENABLE ROW LEVEL SECURITY;
-- Served through the API only.
REVOKE ALL ON TABLE public.grocery_items FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- Structured basket on errands
-- ---------------------------------------------------------------------------
ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS errand_items jsonb,
  ADD COLUMN IF NOT EXISTS goods_estimate numeric;

ALTER TABLE public.deliveries
  ADD CONSTRAINT deliveries_errand_items_check
    CHECK (errand_items IS NULL OR jsonb_typeof(errand_items) = 'array');

GRANT SELECT (errand_items, goods_estimate) ON TABLE public.deliveries TO authenticated;

-- 'credited' = the unspent money went to the Hokada Change wallet.
ALTER TABLE public.deliveries DROP CONSTRAINT deliveries_refund_status_check;
ALTER TABLE public.deliveries ADD CONSTRAINT deliveries_refund_status_check
  CHECK (refund_status IS NULL OR refund_status IN ('none', 'pending', 'refunded', 'failed', 'credited'));

-- ---------------------------------------------------------------------------
-- Hokada Change wallet (amounts in kobo)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wallets (
  customer_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  balance_kobo bigint NOT NULL DEFAULT 0 CHECK (balance_kobo >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wallet_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  delivery_id uuid REFERENCES public.deliveries (id) ON DELETE SET NULL,
  amount_kobo bigint NOT NULL CHECK (amount_kobo <> 0),
  kind text NOT NULL CHECK (kind IN ('errand_change', 'payment', 'adjustment')),
  description text NOT NULL CHECK (length(description) <= 200),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- An errand can only ever credit change once.
CREATE UNIQUE INDEX IF NOT EXISTS wallet_transactions_one_change_per_errand
  ON public.wallet_transactions (delivery_id)
  WHERE kind = 'errand_change';

CREATE INDEX IF NOT EXISTS wallet_transactions_customer_idx
  ON public.wallet_transactions (customer_id, created_at DESC);

ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Customers read their own wallet"
  ON public.wallets FOR SELECT TO authenticated
  USING (customer_id = auth.uid());

CREATE POLICY "Customers read their own wallet history"
  ON public.wallet_transactions FOR SELECT TO authenticated
  USING (customer_id = auth.uid());

REVOKE ALL ON TABLE public.wallets, public.wallet_transactions FROM anon, authenticated;
GRANT SELECT ON TABLE public.wallets, public.wallet_transactions TO authenticated;

-- ---------------------------------------------------------------------------
-- Credit the unspent goods money of a delivered errand, exactly once.
-- Called by the API (service role) after the rider hands over the groceries.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.credit_errand_change(p_delivery_id uuid)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  d record;
  change_kobo bigint;
BEGIN
  SELECT id, customer_id, delivery_kind, status, payment_status,
         goods_budget, goods_spent, refund_status
    INTO d
    FROM public.deliveries
   WHERE id = p_delivery_id
   FOR UPDATE;

  IF NOT FOUND
     OR d.delivery_kind <> 'errand'
     OR d.status <> 'delivered'
     OR d.payment_status <> 'paid'
     OR d.goods_spent IS NULL THEN
    RAISE EXCEPTION 'This errand is not ready for Hokada Change';
  END IF;

  -- Already settled (credited, or an older Paystack refund).
  IF d.refund_status IS NOT NULL THEN
    RETURN 0;
  END IF;

  change_kobo := round((d.goods_budget - d.goods_spent) * 100);

  IF change_kobo <= 0 THEN
    UPDATE public.deliveries
       SET refund_status = 'none', refund_amount_kobo = 0
     WHERE id = d.id;
    RETURN 0;
  END IF;

  INSERT INTO public.wallets (customer_id, balance_kobo)
  VALUES (d.customer_id, change_kobo)
  ON CONFLICT (customer_id) DO UPDATE
    SET balance_kobo = public.wallets.balance_kobo + EXCLUDED.balance_kobo,
        updated_at = now();

  INSERT INTO public.wallet_transactions (customer_id, delivery_id, amount_kobo, kind, description)
  VALUES (d.customer_id, d.id, change_kobo, 'errand_change', 'Change from your shopping errand');

  UPDATE public.deliveries
     SET refund_status = 'credited', refund_amount_kobo = change_kobo
   WHERE id = d.id;

  RETURN change_kobo;
END;
$function$;

REVOKE ALL ON FUNCTION public.credit_errand_change(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_errand_change(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- Starter price list: estimated Lagos supermarket prices (₦), December 2026.
-- Prices move often; admins should review them in the Supabase table editor.
-- ---------------------------------------------------------------------------
INSERT INTO public.grocery_items (category, name, size, estimated_price, sort_order) VALUES
  ('Rice & grains', 'Mama Gold Rice', '5kg', 9500, 10),
  ('Rice & grains', 'Mama Gold Rice', '10kg', 18500, 11),
  ('Rice & grains', 'Mama Gold Rice', '25kg', 42000, 12),
  ('Rice & grains', 'Mama Gold Rice', '50kg', 82000, 13),
  ('Rice & grains', 'Royal Stallion Rice', '5kg', 9500, 14),
  ('Rice & grains', 'Royal Stallion Rice', '50kg', 80000, 15),
  ('Rice & grains', 'Honey Beans', '1kg', 3000, 16),
  ('Rice & grains', 'Golden Penny Semovita', '1kg', 2000, 17),
  ('Rice & grains', 'Golden Penny Semovita', '5kg', 9000, 18),
  ('Rice & grains', 'Honeywell Wheat Meal', '1kg', 2400, 19),
  ('Rice & grains', 'Ijebu Garri', '1kg', 1500, 20),
  ('Rice & grains', 'Quaker Oats', '500g', 3500, 21),

  ('Pasta & noodles', 'Golden Penny Spaghetti', '500g', 1300, 30),
  ('Pasta & noodles', 'Dangote Spaghetti', '500g', 1100, 31),
  ('Pasta & noodles', 'Golden Penny Macaroni', '500g', 1300, 32),
  ('Pasta & noodles', 'Indomie Chicken Noodles', '70g', 300, 33),
  ('Pasta & noodles', 'Indomie Chicken Noodles', 'Carton of 40', 10500, 34),
  ('Pasta & noodles', 'Indomie Super Pack', '120g', 450, 35),

  ('Cooking', 'Kings Vegetable Oil', '1L', 3500, 40),
  ('Cooking', 'Kings Vegetable Oil', '3L', 10000, 41),
  ('Cooking', 'Power Oil', '1L', 3400, 42),
  ('Cooking', 'Gino Tomato Paste', '70g sachet', 200, 43),
  ('Cooking', 'Gino Tomato Paste', '400g tin', 1800, 44),
  ('Cooking', 'Maggi Star Seasoning Cubes', 'Pack of 100', 2200, 45),
  ('Cooking', 'Knorr Chicken Cubes', 'Pack of 50', 1600, 46),
  ('Cooking', 'Dangote Salt', '500g', 450, 47),
  ('Cooking', 'Dangote Sugar', '1kg', 2400, 48),
  ('Cooking', 'Titus Sardines', '125g tin', 1500, 49),

  ('Breakfast & drinks', 'Peak Milk Powder', '400g refill', 5200, 60),
  ('Breakfast & drinks', 'Peak Evaporated Milk', '160g tin', 900, 61),
  ('Breakfast & drinks', 'Dano Milk Powder', '400g refill', 4800, 62),
  ('Breakfast & drinks', 'Milo', '500g refill', 5000, 63),
  ('Breakfast & drinks', 'Bournvita', '500g refill', 4500, 64),
  ('Breakfast & drinks', 'Lipton Yellow Label Tea', '50 bags', 1800, 65),
  ('Breakfast & drinks', 'Nescafé Classic', '50g', 2500, 66),
  ('Breakfast & drinks', 'Chivita Juice', '1L', 2500, 67),
  ('Breakfast & drinks', 'Coca-Cola', '50cl bottle', 500, 68),
  ('Breakfast & drinks', 'Coca-Cola', 'Pack of 12 (50cl)', 5500, 69),
  ('Breakfast & drinks', 'Eva Water', 'Pack of 12 (75cl)', 3000, 70),

  ('Fresh & bakery', 'Eggs', 'Crate of 30', 6000, 80),
  ('Fresh & bakery', 'Sliced Bread', 'Large loaf', 1800, 81),
  ('Fresh & bakery', 'Frozen Whole Chicken', 'About 1.2kg', 7000, 82),
  ('Fresh & bakery', 'Frozen Titus Fish', '1kg', 5500, 83),

  ('Household & care', 'Toilet Roll', 'Pack of 4', 2000, 90),
  ('Household & care', 'Omo Detergent', '900g', 3500, 91),
  ('Household & care', 'Morning Fresh Dish Soap', '450ml', 1600, 92),
  ('Household & care', 'Hypo Bleach', '1L', 1400, 93),
  ('Household & care', 'Dettol Antiseptic', '250ml', 2800, 94),
  ('Household & care', 'Close-Up Toothpaste', '140g', 1500, 95),
  ('Household & care', 'Lux Beauty Soap', '150g', 800, 96),
  ('Household & care', 'Always Maxi Pads', 'Pack of 8', 1300, 97),
  ('Household & care', 'Raid Insect Killer', '300ml', 3500, 98)
ON CONFLICT (name, size) DO NOTHING;
