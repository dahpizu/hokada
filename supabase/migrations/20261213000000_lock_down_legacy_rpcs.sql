-- All rider delivery actions now go through the Express API, which enforces
-- online status and the one-active-delivery rule. These legacy SECURITY
-- DEFINER RPCs let signed-in users bypass those checks, so revoke them.
REVOKE ALL ON FUNCTION public.accept_delivery(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_available_deliveries() FROM PUBLIC, anon, authenticated;

-- complete_paid_delivery is a trigger function; nobody needs to call it.
REVOKE ALL ON FUNCTION public.complete_paid_delivery() FROM PUBLIC, anon, authenticated;

-- A rider may hold at most one active delivery. This closes the race where
-- two concurrent accepts both pass the API's "no active delivery" check.
-- If this fails, a rider already has more than one active delivery:
-- resolve those rows first.
CREATE UNIQUE INDEX IF NOT EXISTS deliveries_one_active_per_rider
  ON public.deliveries (rider_id)
  WHERE rider_id IS NOT NULL
    AND status IN (
      'accepted',
      'in_transit',
      'arrived',
      'collected',
      'going_to_dropoff',
      'arrived_at_dropoff'
    );
