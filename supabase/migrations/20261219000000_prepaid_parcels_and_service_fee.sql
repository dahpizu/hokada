-- Parcels are paid when booked (like grocery errands), and grocery orders
-- carry a service fee.
--
-- * deliveries.service_fee: naira, charged on grocery orders on top of the
--   errand fee and grocery budget. Not shared with the rider.
-- * deliveries.cancellation_fee_kobo: kept from the refund when a customer
--   cancels a paid parcel after a rider accepted it. It is the rider's.
-- * pay_with_wallet: charges the service fee too, and takes parcel payments
--   at booking (awaiting_payment) as well as the old pay-at-drop-off.
-- * credit_card_refund_to_wallet: keeps back the cancellation fee.
-- * deliveries.offline_nudged_at: set once offline riders have been told a
--   paid order is waiting (server only).
-- * Status rules: prepaid parcels leave awaiting_payment when paid, the API
--   may cancel a paid parcel before pickup, and no rider may take an unpaid
--   order.

ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS service_fee numeric(12, 2) NOT NULL DEFAULT 0
    CHECK (service_fee >= 0 AND service_fee <= 10000),
  ADD COLUMN IF NOT EXISTS cancellation_fee_kobo bigint NOT NULL DEFAULT 0
    CHECK (cancellation_fee_kobo >= 0 AND cancellation_fee_kobo <= 100000),
  -- When offline riders were alerted that this paid order is still waiting.
  ADD COLUMN IF NOT EXISTS offline_nudged_at timestamptz;

-- Customers read their own orders directly (row security limits the rows).
GRANT SELECT (service_fee, cancellation_fee_kobo) ON TABLE public.deliveries TO authenticated;

ALTER TABLE public.wallet_transactions DROP CONSTRAINT IF EXISTS wallet_transactions_kind_check;
ALTER TABLE public.wallet_transactions ADD CONSTRAINT wallet_transactions_kind_check
  CHECK (kind IN ('errand_change', 'payment', 'refund', 'card_refund', 'withdrawal',
                  'withdrawal_returned', 'adjustment', 'cancellation_fee'));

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
  at_booking boolean;
  total_kobo bigint;
  balance bigint;
  use_kobo bigint;
BEGIN
  SELECT id, customer_id, delivery_kind, status, payment_status, delivery_fee,
         goods_budget, service_fee, wallet_paid_kobo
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
    + COALESCE(d.service_fee, 0)) * 100);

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

-- ---------------------------------------------------------------------------
-- Refund a cancelled, paid order to Hokada Change. The Hokada Change part was
-- already returned by the cancel trigger; this credits the card part, then
-- keeps back the cancellation fee (if any), exactly once.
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
  fee_kobo bigint;
BEGIN
  SELECT id, customer_id, status, payment_status, payment_provider,
         payment_amount_kobo, wallet_paid_kobo, refund_status, cancellation_fee_kobo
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
  fee_kobo := LEAST(coalesce(d.cancellation_fee_kobo, 0), card_kobo + coalesce(d.wallet_paid_kobo, 0));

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

  IF fee_kobo > 0 THEN
    UPDATE public.wallets
       SET balance_kobo = balance_kobo - fee_kobo, updated_at = now()
     WHERE customer_id = d.customer_id;

    INSERT INTO public.wallet_transactions (customer_id, delivery_id, amount_kobo, kind, description)
    VALUES (d.customer_id, d.id, -fee_kobo, 'cancellation_fee',
            'Cancellation fee for order #' || upper(left(d.id::text, 8)) || ' (paid to the rider)');
  END IF;

  -- refund_amount_kobo = what the customer got back in Hokada Change.
  UPDATE public.deliveries
     SET refund_status = 'credited',
         refund_amount_kobo = card_kobo + coalesce(d.wallet_paid_kobo, 0) - fee_kobo
   WHERE id = d.id;

  RETURN card_kobo;
END;
$function$;

REVOKE ALL ON FUNCTION public.credit_card_refund_to_wallet(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_card_refund_to_wallet(uuid) TO service_role;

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

  -- Prepayment (errand or parcel) confirmed by the API: release the order
  -- to riders.
  IF OLD.status = 'awaiting_payment' AND NEW.status = 'searching' THEN
    IF NEW.payment_status IS DISTINCT FROM 'paid'
       OR actor_id IS NOT NULL THEN
      RAISE EXCEPTION 'Only a confirmed prepayment can release an order';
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
