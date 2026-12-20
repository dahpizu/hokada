-- Shopping from two supermarkets in one order.
--
-- deliveries.errand_stops: the shops in the order the rider visits them, with
-- each shop's receipt and what was spent there once done. Empty for orders
-- from one shop. Written by the API only (riders and customers can't update
-- deliveries directly). supermarket_id / supermarket_branch_id / pickup_* stay
-- the first shop, so everything built for one-shop orders keeps working.
-- Each line of errand_items carries "stop": the shop it comes from.

ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS errand_stops jsonb
    CHECK (
      errand_stops IS NULL
      OR (jsonb_typeof(errand_stops) = 'array' AND jsonb_array_length(errand_stops) BETWEEN 2 AND 2)
    );

-- Customers see which shops their order uses (receipts stay behind signed links).
GRANT SELECT (errand_stops) ON TABLE public.deliveries TO authenticated;
