-- "Delete my account" (required by the app stores).
-- Orders stay as business records with the person removed. A rider's
-- identity check is archived and kept for 2 years (see the privacy policy),
-- then deleted by the API.

CREATE TABLE IF NOT EXISTS public.closed_rider_records (
  rider_id uuid PRIMARY KEY,
  kyc jsonb,
  document_paths text[] NOT NULL DEFAULT '{}',
  closed_at timestamptz NOT NULL DEFAULT now(),
  delete_after timestamptz NOT NULL DEFAULT now() + interval '2 years'
);
ALTER TABLE public.closed_rider_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.closed_rider_records FROM anon, authenticated;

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

  -- A booked (not started) job goes back to all riders: the rider dropped it
  -- or didn't show up. Only the API (no auth.uid()) may do this.
  IF OLD.status = 'booked' AND NEW.status = 'searching' THEN
    IF actor_id IS NOT NULL OR NEW.rider_id IS NOT NULL THEN
      RAISE EXCEPTION 'Only HOKADA can release a booked delivery';
    END IF;
    RETURN NEW;
  END IF;

  -- A rider deleted their account: finished orders keep their records but
  -- lose the link to the rider. Only HOKADA (no auth.uid()) does this.
  IF NEW.rider_id IS NULL
     AND OLD.rider_id IS NOT NULL
     AND OLD.status IN ('delivered', 'cancelled')
     AND NEW.status = OLD.status
     AND actor_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Protect rider assignment on every delivery update.
  IF NEW.rider_id IS DISTINCT FROM OLD.rider_id THEN
    IF OLD.rider_id IS NOT NULL THEN
      RAISE EXCEPTION 'The assigned rider cannot be changed during delivery';
    END IF;

    IF NEW.rider_id IS NOT NULL THEN
      IF NEW.status NOT IN ('accepted', 'booked') THEN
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

    -- Nothing on the list was in the shop: the API (never a user) closes a
    -- prepaid errand at the store before anything is bought, and refunds it.
    IF OLD.delivery_kind = 'errand'
       AND OLD.payment_status = 'paid'
       AND OLD.status = 'arrived'
       AND OLD.goods_spent IS NULL
       AND actor_id IS NULL THEN
      RETURN NEW;
    END IF;

    -- Customer cancellation: only before package collection, while unpaid.
    IF OLD.status NOT IN (
      'awaiting_payment', 'searching', 'pending', 'booked', 'accepted', 'in_transit', 'arrived'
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
  IF OLD.status IN ('searching', 'pending') AND NEW.status IN ('accepted', 'booked') THEN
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
    (OLD.status = 'booked' AND NEW.status = 'accepted')
    OR (OLD.status = 'accepted' AND NEW.status = 'in_transit')
    OR (OLD.status = 'in_transit' AND NEW.status = 'arrived')
    OR (OLD.status = 'arrived' AND NEW.status = 'collected')
    OR (OLD.status = 'collected' AND NEW.status = 'going_to_dropoff')
    OR (OLD.status = 'going_to_dropoff' AND NEW.status = 'arrived_at_dropoff')
    OR (
      OLD.status = 'arrived_at_dropoff'
      AND NEW.status = 'delivered'
      AND (
        OLD.payment_status = 'paid'
        -- The API records a Paystack-confirmed payment and completes the
        -- parcel in the same update. Only the server (no auth.uid()) may.
        OR (NEW.payment_status = 'paid' AND actor_id IS NULL)
      )
    )
  ) THEN
    RAISE EXCEPTION 'Invalid delivery status transition: % to %',
      OLD.status, NEW.status;
  END IF;

  RETURN NEW;
END;
$function$;
