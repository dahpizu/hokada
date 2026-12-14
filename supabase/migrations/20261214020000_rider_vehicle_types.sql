-- Rider vehicle types (bicycle, scooter, ladies bike, motorcycle).
-- The API only offers each rider jobs their vehicle can handle, using the
-- trip distance and package size (rules in shared/vehicles.js).

ALTER TABLE public.rider_profiles
  ADD COLUMN IF NOT EXISTS vehicle_type text NOT NULL DEFAULT 'motorcycle';

ALTER TABLE public.rider_profiles
  ADD CONSTRAINT rider_profiles_vehicle_type_check
    CHECK (vehicle_type IN ('bicycle', 'scooter', 'ladies_bike', 'motorcycle'));

-- Existing riders keep 'motorcycle' (the only vehicle used before this).

-- Road distance of the trip, recorded when the delivery is priced.
ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS distance_km numeric
    CHECK (distance_km IS NULL OR distance_km > 0);
