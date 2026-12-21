-- Old helper from before the server handled rider details. The apps no longer
-- call it, and it gave customers their rider's phone number even after a
-- delivery had ended. The server's /api/deliveries/:id/rider route (phone only
-- during an active trip) is the only way now.
REVOKE ALL ON FUNCTION public.get_delivery_rider_profile(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_delivery_rider_profile(uuid) TO service_role;
