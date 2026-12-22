-- Find the rider first, then pay.
-- Express orders now go to riders before payment. The first rider to say yes
-- holds the order ("awaiting_payment" with the rider set) while the customer
-- pays; the payment starts the job ("accepted"). If the customer doesn't pay
-- in time, or the rider gives up, HOKADA releases or closes the order. Nothing
-- is charged until a rider is found. Scheduled orders stay paid upfront.

-- When the rider said yes, for the payment time limit.
ALTER TABLE public.deliveries ADD COLUMN IF NOT EXISTS rider_found_at timestamptz;
GRANT SELECT (rider_found_at) ON TABLE public.deliveries TO authenticated;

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
     OR NEW.goods_budget IS DISTINCT FROM OLD.goods_budget
     OR NEW.service_fee IS DISTINCT FROM OLD.service_fee THEN
    RAISE EXCEPTION 'Errand details cannot be changed after creation';
  END IF;

  -- Only HOKADA (no auth.uid()) sets a cancellation fee.
  IF actor_id IS NOT NULL
     AND NEW.cancellation_fee_kobo IS DISTINCT FROM OLD.cancellation_fee_kobo THEN
    RAISE EXCEPTION 'The cancellation fee is set by HOKADA';
  END IF;

  -- A booked (not started) job goes back to all riders: the rider dropped it
  -- or didn't show up. Only the API (no auth.uid()) may do this.
  IF OLD.status = 'booked' AND NEW.status = 'searching' THEN
    IF actor_id IS NOT NULL OR NEW.rider_id IS NOT NULL THEN
      RAISE EXCEPTION 'Only HOKADA can release a booked delivery';
    END IF;
    RETURN NEW;
  END IF;

  -- Find the rider first: the rider who said yes gives up (or the customer
  -- didn't pay in time) before any money came in, so the job goes back to
  -- every rider. Only the API (no auth.uid()) may do this.
  IF OLD.status = 'awaiting_payment'
     AND OLD.rider_id IS NOT NULL
     AND NEW.status = 'searching'
     AND NEW.rider_id IS NULL THEN
    IF actor_id IS NOT NULL OR OLD.payment_status = 'paid' THEN
      RAISE EXCEPTION 'Only HOKADA can release this order';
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
      IF NEW.status NOT IN ('accepted', 'booked', 'awaiting_payment') THEN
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

  -- Prepayment (errand or parcel) confirmed by the API: release the order
  -- to riders.
  IF OLD.status = 'awaiting_payment' AND NEW.status = 'searching' THEN
    IF NEW.payment_status IS DISTINCT FROM 'paid'
       OR actor_id IS NOT NULL THEN
      RAISE EXCEPTION 'Only a confirmed prepayment can release an order';
    END IF;
    RETURN NEW;
  END IF;

  -- Find the rider first: the rider's payment came in, so the job starts.
  IF OLD.status = 'awaiting_payment' AND NEW.status = 'accepted' THEN
    IF OLD.rider_id IS NULL
       OR NEW.rider_id IS DISTINCT FROM OLD.rider_id
       OR NEW.payment_status IS DISTINCT FROM 'paid'
       OR actor_id IS NOT NULL THEN
      RAISE EXCEPTION 'Only a confirmed payment can start this order';
    END IF;
    RETURN NEW;
  END IF;

  -- Find the rider first: a rider says yes to an unpaid order, which then
  -- waits for the customer to pay. Only the API (no auth.uid()) may do this.
  IF OLD.status IN ('searching', 'pending') AND NEW.status = 'awaiting_payment' THEN
    IF OLD.rider_id IS NOT NULL
       OR NEW.rider_id IS NULL
       OR OLD.payment_status IS DISTINCT FROM 'unpaid'
       OR actor_id IS NOT NULL THEN
      RAISE EXCEPTION 'Only HOKADA can hold an order for a rider';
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

    -- A prepaid parcel may be cancelled by the API (customer request, or no
    -- rider found) any time before the package is collected. The API
    -- refunds it to Hokada Change, minus a cancellation fee once a rider has
    -- accepted.
    IF OLD.delivery_kind IS DISTINCT FROM 'errand'
       AND OLD.payment_status = 'paid'
       AND OLD.status IN ('searching', 'pending', 'booked', 'accepted', 'in_transit', 'arrived')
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

    -- Every order is paid upfront now, parcels as well as errands.
    IF OLD.payment_status IS DISTINCT FROM 'paid' THEN
      RAISE EXCEPTION 'An order must be paid before a rider can accept it';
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
         goods_budget, service_fee, wallet_paid_kobo, discount_kobo, rider_id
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
           -- A rider already said yes (find the rider first): the job starts.
           status = CASE
             WHEN at_booking AND d.rider_id IS NOT NULL THEN 'accepted'
             WHEN at_booking THEN 'searching'
             ELSE 'delivered'
           END,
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

-- A rider holding an order (waiting for the customer to pay) can't take
-- another Express job at the same time.
DROP INDEX IF EXISTS public.deliveries_one_active_per_rider;
CREATE UNIQUE INDEX deliveries_one_active_per_rider
  ON public.deliveries (rider_id)
  WHERE rider_id IS NOT NULL
    AND scheduled_start IS NULL
    AND status IN (
      'awaiting_payment',
      'accepted',
      'in_transit',
      'arrived',
      'collected',
      'going_to_dropoff',
      'arrived_at_dropoff'
    );
