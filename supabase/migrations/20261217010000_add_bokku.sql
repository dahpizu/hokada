-- Bokku! Mart and its Lagos branches.
-- Addresses: Bokku's own announcements (x.com/bokkumart, LinkedIn) and business
-- directories. Coordinates: OpenStreetMap, street- or neighbourhood-level, the
-- same accuracy as the other seeded chains. Riders navigate by the address text.
-- Ikorodu (Adamo) and Epe stores are left out until their positions are confirmed.

INSERT INTO public.supermarkets (name) VALUES ('Bokku')
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.supermarket_branches (supermarket_id, label, address, lat, lng)
SELECT s.id, b.label, b.address, b.lat, b.lng
FROM (VALUES
  ('Ogba', 'Primary 7, Acme Road, Ogba, Ikeja, Lagos', 6.62556, 3.34491),
  ('Lawanson', '115 Ebun Street, off Itire Road, Lawanson, Surulere, Lagos', 6.51198, 3.35006),
  ('Oshodi', '82 Mafoluku Road, Oshodi, Lagos', 6.55604, 3.33411),
  ('Shomolu', '23 Fakorede Street, Shomolu, Lagos', 6.53234, 3.37988),
  ('Ikotun', '36 Igando Road, Ikotun, Lagos', 6.55230, 3.26827),
  ('Ijegun', '57 Isheri-Oshun Road, Ijegun, Lagos', 6.51844, 3.28889)
) AS b(label, address, lat, lng)
JOIN public.supermarkets s ON s.name = 'Bokku'
WHERE NOT EXISTS (
  SELECT 1 FROM public.supermarket_branches x
  WHERE x.supermarket_id = s.id AND x.label = b.label
);
