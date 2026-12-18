-- Riders may carry several scheduled deliveries from the same window in one
-- trip. The one-active-delivery rule now covers only Express parcels and
-- shopping errands; the API limits trips (same window, nearby, at most 3).
DROP INDEX IF EXISTS public.deliveries_one_active_per_rider;
CREATE UNIQUE INDEX deliveries_one_active_per_rider
  ON public.deliveries (rider_id)
  WHERE rider_id IS NOT NULL
    AND scheduled_start IS NULL
    AND status IN (
      'accepted',
      'in_transit',
      'arrived',
      'collected',
      'going_to_dropoff',
      'arrived_at_dropoff'
    );
