-- Customers may only read the rider's live location once the rider is at the
-- store / pickup, or carrying the order to them. Before that (accepted,
-- heading to pickup) the rider's position stays private.
-- Realtime respects this policy too.
DROP POLICY IF EXISTS "Customers can read active delivery locations" ON public.delivery_live_locations;

CREATE POLICY "Customers can read active delivery locations" ON public.delivery_live_locations
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.deliveries d
    WHERE d.id = delivery_live_locations.delivery_id
      AND d.customer_id = auth.uid()
      AND d.status = ANY (ARRAY['arrived', 'collected', 'going_to_dropoff', 'arrived_at_dropoff'])
  ));
