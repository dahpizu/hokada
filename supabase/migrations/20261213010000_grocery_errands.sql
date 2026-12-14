-- Grocery errands: a rider shops at an admin-approved supermarket and
-- delivers to the customer. The customer prepays the errand fee plus a goods
-- budget; the rider uploads the receipt; unspent budget is refunded.

-- ---------------------------------------------------------------------------
-- Approved supermarkets (managed by admins in the Supabase dashboard).
-- Customers choose a supermarket by name only; the API sends the rider to
-- the active branch nearest the customer's drop-off.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.supermarkets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (length(trim(name)) BETWEEN 1 AND 150),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.supermarket_branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supermarket_id uuid NOT NULL REFERENCES public.supermarkets (id) ON DELETE CASCADE,
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 100),
  address text NOT NULL CHECK (length(trim(address)) BETWEEN 1 AND 500),
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (supermarket_id, label)
);

CREATE INDEX IF NOT EXISTS supermarket_branches_supermarket_id_idx
  ON public.supermarket_branches (supermarket_id);

ALTER TABLE public.supermarkets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supermarket_branches ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Signed-in users can read active supermarkets"
  ON public.supermarkets FOR SELECT TO authenticated
  USING (is_active);

REVOKE ALL ON TABLE public.supermarkets FROM anon, authenticated;
GRANT SELECT ON TABLE public.supermarkets TO authenticated;

-- Branch locations are server-only: no client policies or grants.
REVOKE ALL ON TABLE public.supermarket_branches FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- Errand columns on deliveries
-- ---------------------------------------------------------------------------
ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS delivery_kind text NOT NULL DEFAULT 'parcel',
  ADD COLUMN IF NOT EXISTS supermarket_id uuid REFERENCES public.supermarkets (id),
  ADD COLUMN IF NOT EXISTS supermarket_branch_id uuid REFERENCES public.supermarket_branches (id),
  ADD COLUMN IF NOT EXISTS shopping_list text,
  ADD COLUMN IF NOT EXISTS goods_budget numeric,
  ADD COLUMN IF NOT EXISTS goods_spent numeric,
  ADD COLUMN IF NOT EXISTS receipt_path text,
  ADD COLUMN IF NOT EXISTS refund_status text,
  ADD COLUMN IF NOT EXISTS refund_amount_kobo bigint;

ALTER TABLE public.deliveries
  ADD CONSTRAINT deliveries_delivery_kind_check
    CHECK (delivery_kind IN ('parcel', 'errand')),
  ADD CONSTRAINT deliveries_errand_fields_check
    CHECK (
      delivery_kind = 'parcel'
      OR (
        supermarket_id IS NOT NULL
        AND supermarket_branch_id IS NOT NULL
        AND shopping_list IS NOT NULL
        AND length(trim(shopping_list)) BETWEEN 1 AND 2000
        AND goods_budget > 0
      )
    ),
  ADD CONSTRAINT deliveries_goods_spent_check
    CHECK (goods_spent IS NULL OR (goods_spent > 0 AND goods_spent <= goods_budget)),
  ADD CONSTRAINT deliveries_refund_status_check
    CHECK (refund_status IS NULL OR refund_status IN ('none', 'pending', 'refunded', 'failed')),
  ADD CONSTRAINT deliveries_refund_amount_check
    CHECK (refund_amount_kobo IS NULL OR refund_amount_kobo >= 0);

-- Errands wait in awaiting_payment until Paystack confirms the prepayment.
ALTER TABLE public.deliveries DROP CONSTRAINT deliveries_status_check;
ALTER TABLE public.deliveries ADD CONSTRAINT deliveries_status_check
  CHECK (status IN (
    'awaiting_payment', 'searching', 'pending', 'accepted', 'in_transit',
    'arrived', 'collected', 'going_to_dropoff', 'arrived_at_dropoff',
    'delivered', 'cancelled'
  ));

CREATE INDEX IF NOT EXISTS deliveries_supermarket_id_idx
  ON public.deliveries (supermarket_id);

-- Customers read their deliveries through per-column grants.
GRANT SELECT (
  delivery_kind, supermarket_id, shopping_list, goods_budget, goods_spent,
  refund_status, refund_amount_kobo
) ON TABLE public.deliveries TO authenticated;
-- receipt_path is deliberately not granted: receipts are served through
-- short-lived signed URLs from the API.

-- ---------------------------------------------------------------------------
-- Prepaid errands must not auto-complete when the rider reaches drop-off;
-- the rider confirms the hand-over instead.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_paid_delivery()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW.delivery_kind = 'parcel'
     AND NEW.payment_status = 'paid'
     AND NEW.status = 'arrived_at_dropoff' THEN
    NEW.status := 'delivered';
    NEW.updated_at := now();
  END IF;

  RETURN NEW;
END;
$function$;

-- ---------------------------------------------------------------------------
-- Status transitions, extended for errands
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_delivery_status_transitions()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  actor_id uuid := auth.uid();
BEGIN
  -- Errand identity and budget are fixed once created.
  IF NEW.delivery_kind IS DISTINCT FROM OLD.delivery_kind
     OR NEW.supermarket_id IS DISTINCT FROM OLD.supermarket_id
     OR NEW.supermarket_branch_id IS DISTINCT FROM OLD.supermarket_branch_id
     OR NEW.goods_budget IS DISTINCT FROM OLD.goods_budget THEN
    RAISE EXCEPTION 'Errand details cannot be changed after creation';
  END IF;

  -- Protect rider assignment on every delivery update.
  IF NEW.rider_id IS DISTINCT FROM OLD.rider_id THEN
    IF OLD.rider_id IS NOT NULL THEN
      RAISE EXCEPTION 'The assigned rider cannot be changed during delivery';
    END IF;

    IF NEW.rider_id IS NOT NULL THEN
      IF NEW.status IS DISTINCT FROM 'accepted' THEN
        RAISE EXCEPTION 'A rider must accept a delivery when claiming it';
      END IF;

      IF actor_id IS NOT NULL AND actor_id IS DISTINCT FROM NEW.rider_id THEN
        RAISE EXCEPTION 'Only the assigned rider can accept this delivery';
      END IF;
    END IF;
  END IF;

  -- Ignore updates that do not change the status.
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  -- Errand prepayment confirmed by the API: release the errand to riders.
  IF OLD.status = 'awaiting_payment' AND NEW.status = 'searching' THEN
    IF OLD.delivery_kind IS DISTINCT FROM 'errand'
       OR NEW.payment_status IS DISTINCT FROM 'paid'
       OR actor_id IS NOT NULL THEN
      RAISE EXCEPTION 'Only a confirmed prepayment can release an errand';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status = 'cancelled' THEN
    -- A prepaid errand may be cancelled (and refunded by the API) only
    -- before any rider accepts it.
    IF OLD.delivery_kind = 'errand'
       AND OLD.payment_status = 'paid'
       AND OLD.status = 'searching'
       AND OLD.rider_id IS NULL
       AND actor_id IS NULL THEN
      RETURN NEW;
    END IF;

    -- Customer cancellation: only before package collection, while unpaid.
    IF OLD.status NOT IN (
      'awaiting_payment', 'searching', 'pending', 'accepted', 'in_transit', 'arrived'
    ) OR OLD.payment_status IS DISTINCT FROM 'unpaid' THEN
      RAISE EXCEPTION 'This delivery cannot be cancelled at its current stage';
    END IF;

    IF actor_id IS NOT NULL AND actor_id IS DISTINCT FROM OLD.customer_id THEN
      RAISE EXCEPTION 'Only the customer can cancel this delivery';
    END IF;

    IF actor_id IS NOT NULL
       AND actor_id = OLD.customer_id
       AND (
         NEW.rider_id IS DISTINCT FROM OLD.rider_id
         OR NEW.rider_name IS DISTINCT FROM OLD.rider_name
         OR NEW.rider_lat IS DISTINCT FROM OLD.rider_lat
         OR NEW.rider_lng IS DISTINCT FROM OLD.rider_lng
         OR NEW.rider_accuracy IS DISTINCT FROM OLD.rider_accuracy
         OR NEW.rider_heading IS DISTINCT FROM OLD.rider_heading
         OR NEW.rider_speed IS DISTINCT FROM OLD.rider_speed
       ) THEN
      RAISE EXCEPTION 'Customers cannot modify rider information';
    END IF;

    RETURN NEW;
  END IF;

  -- Rider claims an unassigned delivery.
  IF OLD.status IN ('searching', 'pending') AND NEW.status = 'accepted' THEN
    IF OLD.rider_id IS NOT NULL OR NEW.rider_id IS NULL THEN
      RAISE EXCEPTION 'This delivery is already assigned or cannot be claimed';
    END IF;

    IF OLD.delivery_kind = 'errand' AND OLD.payment_status IS DISTINCT FROM 'paid' THEN
      RAISE EXCEPTION 'An errand must be prepaid before a rider can accept it';
    END IF;

    IF actor_id IS NOT NULL AND actor_id IS DISTINCT FROM NEW.rider_id THEN
      RAISE EXCEPTION 'Only the assigned rider can accept this delivery';
    END IF;

    RETURN NEW;
  END IF;

  -- Subsequent transitions must retain the assigned rider.
  IF OLD.rider_id IS NULL OR NEW.rider_id IS DISTINCT FROM OLD.rider_id THEN
    RAISE EXCEPTION 'The assigned rider cannot be changed during delivery';
  END IF;

  IF actor_id IS NOT NULL AND actor_id IS DISTINCT FROM OLD.rider_id THEN
    RAISE EXCEPTION 'Only the assigned rider can update delivery progress';
  END IF;

  -- An errand's goods count as collected only with a receipt on file.
  IF OLD.delivery_kind = 'errand'
     AND NEW.status = 'collected'
     AND (NEW.receipt_path IS NULL OR NEW.goods_spent IS NULL) THEN
    RAISE EXCEPTION 'Upload the shopping receipt before marking groceries bought';
  END IF;

  IF NOT (
    (OLD.status = 'accepted' AND NEW.status = 'in_transit')
    OR (OLD.status = 'in_transit' AND NEW.status = 'arrived')
    OR (OLD.status = 'arrived' AND NEW.status = 'collected')
    OR (OLD.status = 'collected' AND NEW.status = 'going_to_dropoff')
    OR (OLD.status = 'going_to_dropoff' AND NEW.status = 'arrived_at_dropoff')
    OR (
      OLD.status = 'arrived_at_dropoff'
      AND NEW.status = 'delivered'
      AND OLD.payment_status = 'paid'
    )
  ) THEN
    RAISE EXCEPTION 'Invalid delivery status transition: % to %',
      OLD.status, NEW.status;
  END IF;

  RETURN NEW;
END;
$function$;

-- ---------------------------------------------------------------------------
-- Private receipt storage. No client policies: the API issues signed upload
-- and download URLs after checking ownership.
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'errand-receipts',
  'errand-receipts',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- To add a supermarket and a branch (run in the SQL editor):
--   INSERT INTO public.supermarkets (name) VALUES ('Store name');
--   INSERT INTO public.supermarket_branches (supermarket_id, label, address, lat, lng)
--   SELECT id, 'Area', 'Full street address, Lagos', 6.5000, 3.3500
--   FROM public.supermarkets WHERE name = 'Store name';
