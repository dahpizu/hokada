-- Approved Lagos supermarkets and their branches.
-- Sources: official store locators (jendolstores.com, justriteonline.com,
-- marketsquareng.com) and OpenStreetMap. Coordinates come from OpenStreetMap
-- and are street- or neighbourhood-level: accurate enough to pick the
-- nearest branch and price the trip. Riders navigate by the address text.
-- Review and correct in the Supabase dashboard as you confirm each branch.

INSERT INTO public.supermarkets (name) VALUES
  ('Addide'),
  ('Grand Square'),
  ('HubMart'),
  ('Jendol'),
  ('Justrite'),
  ('Market Square'),
  ('Prince Ebeano'),
  ('Shoprite'),
  ('Spar')
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.supermarket_branches (supermarket_id, label, address, lat, lng)
SELECT s.id, b.label, b.address, b.lat, b.lng
FROM (VALUES
  ('Jendol', 'Egbeda', '60 Egbeda-Idimu Road, by Oja Bus Stop, Egbeda, Lagos', 6.60980, 3.29403),
  ('Jendol', 'Abule Egba', '241 Lagos-Abeokuta Expressway, Abule Egba U-Turn, Lagos', 6.64789, 3.30462),
  ('Jendol', 'Isheri', 'Igando-LASU Road, opp. Diamond Estate, Isheri, Lagos', 6.51844, 3.28889),
  ('Jendol', 'Isolo', '10 Egbe Road, opp. Jakande Estate Gate, Oke Afa, Isolo, Lagos', 6.52991, 3.31597),
  ('Jendol', 'Ikorodu (Akasolari)', 'Km 1 Itamaga Road, opp. Akasolari Estate, Ikorodu, Lagos', 6.63118, 3.53282),
  ('Jendol', 'Igando', 'Km 5 LASU-Igando Road, College Bus Stop, Igando, Lagos', 6.54866, 3.23100),
  ('Jendol', 'Alakuko', '790 Lagos-Abeokuta Expressway, beside Alakuko Police Station, Alakuko, Lagos', 6.68429, 3.30642),
  ('Jendol', 'Odogunyan', '91/93 Ikorodu-Sagamu Road, by Fish Farm, Odogunyan, Ikorodu, Lagos', 6.65839, 3.52051),
  ('Jendol', 'Ipaja', '205 Ipaja Road, opp. First Royal Petrol Station, Abule Egun Bus Stop, Ipaja, Lagos', 6.60442, 3.27313),
  ('Jendol', 'Ojodu Berger', '50 Ojodu Berger Road, Grammar School Bus Stop, Ojodu Berger, Lagos', 6.64156, 3.36851),
  ('Jendol', 'Ajah', 'Km 24 Lekki-Epe Expressway, opp. Iyare Motors, Ajah, Lagos', 6.46362, 3.57123),
  ('Justrite', 'Ikeja (Oba Akran)', '142 Oba Akran Avenue, Ikeja, Lagos', 6.59708, 3.34095),
  ('Justrite', 'Ayobo', '142 Ayobo-Ipaja Road, Church Bus Stop, Ayobo, Lagos', 6.59325, 3.22183),
  ('Justrite', 'Abule Egba', 'Abule Egba Roundabout, Lagos-Abeokuta Expressway, Abule Egba, Lagos', 6.64789, 3.30462),
  ('Justrite', 'Ikorodu (Agric)', 'Lagos Road, Agric, by Ogolonto Bus Stop, Ikorodu, Lagos', 6.61963, 3.47476),
  ('Justrite', 'Alakuko', '88/89 Bale Animasaun Road, Alakuko, Lagos', 6.68429, 3.30642),
  ('Justrite', 'Bariga', '56/58 Jagunmolu Street, Bariga, Lagos', 6.54073, 3.38804),
  ('Justrite', 'Dopemu', '23 Okeho Street, by Pako Bus Stop, Dopemu, Lagos', 6.61636, 3.31306),
  ('Justrite', 'Iju', 'Gudugba Bus Stop, beside PM Filling Station, Iju-Ishaga, Lagos', 6.65075, 3.32467),
  ('Justrite', 'Isolo', 'Egbe-Isolo Road, by Gate Bus Stop, Isolo, Lagos', 6.53739, 3.30463),
  ('Justrite', 'Iyana Ipaja', '65 New Ipaja Road, Alaguntan Bus Stop, Iyana Ipaja, Lagos', 6.61731, 3.29734),
  ('Justrite', 'Ojodu', '18 Kosoko Street, Ojodu, Lagos', 6.64146, 3.36916),
  ('Justrite', 'Gowon Estate', '282A 1st Avenue, Gowon Estate, Ipaja, Lagos', 6.60442, 3.26580),
  ('Justrite', 'Akowonjo', '117 Akowonjo Road, Akowonjo, Lagos', 6.59918, 3.29151),
  ('Justrite', 'Igando', 'Km 10 LASU-Isheri Road, opp. Igando Police Station, Igando, Lagos', 6.54866, 3.23100),
  ('Justrite', 'Omole', '18 Ogunnusi Road, Ojodu Akiode Bus Stop, Lagos', 6.65424, 3.35419),
  ('Justrite', 'Ikorodu (Ojogbe)', '21 TOS Benson Road, Ojogbe, Ikorodu, Lagos', 6.62250, 3.49928),
  ('Justrite', 'Casso (Alagbado)', '825 Lagos-Abeokuta Expressway, Casso Bus Stop, Alagbado, Lagos', 6.65970, 3.25577),
  ('Justrite', 'Ekoro', '17 Ekoro Road, Agbelekale, Abule Egba, Lagos', 6.64403, 3.28938),
  ('Justrite', 'Lekki (Ikate)', '36B Kusenla Road, Ikate, Lekki, Lagos', 6.43454, 3.49087),
  ('Justrite', 'Shomolu (Onipan)', '138 Ikorodu Road, Onipan Bus Stop, Shomolu, Lagos', 6.53719, 3.36033),
  ('Justrite', 'Odogunyan', '253 Sagamu Road, Odogunyan, Ikorodu, Lagos', 6.65839, 3.52051),
  ('Justrite', 'Palmgrove', '68 Shipeolu Street, Palmgrove, Lagos', 6.53879, 3.36849),
  ('Justrite', 'Ogba', '7 Ijaye Road, opp. NUJ Building, Ogba, Ikeja, Lagos', 6.63016, 3.33834),
  ('Justrite', 'Meiran', '34 Old Ota Road, Meiran, Lagos', 6.65124, 3.27120),
  ('Market Square', 'Okota', '115/117 Ago Palace Way, Okota, Lagos', 6.50669, 3.32316),
  ('Market Square', 'Maryland', 'Purple Maryland (Maryland Mall), 350/360 Ikorodu Road, Maryland, Lagos', 6.56711, 3.36731),
  ('Market Square', 'Festac', '22 Road, 2nd Avenue, Festac Town, Lagos', 6.46246, 3.28581),
  ('Market Square', 'Lekki (Purple Mall)', 'Purple Mall, Freedom Way, Lekki Phase 1, Lagos', 6.43316, 3.48245),
  ('Market Square', 'Gbagada', 'Gbagada Junction, Mafowoku Bus Stop, Gbagada, Lagos', 6.55807, 3.38362),
  ('Market Square', 'Sangotedo', 'Novare Lekki Mall, Sangotedo, Lagos', 6.46773, 3.63886),
  ('Shoprite', 'Ikeja (Obafemi Awolowo Way)', 'Obafemi Awolowo Way, Alausa, Ikeja, Lagos', 6.61380, 3.35827),
  ('Shoprite', 'Lekki (Bisway Street)', 'Bisway Street, Oniru, Lekki, Lagos', 6.43649, 3.45133),
  ('Shoprite', 'Surulere', 'Adeniran Ogunsanya Street, Surulere, Lagos', 6.49098, 3.35706),
  ('Shoprite', 'Osapa London', 'Ganiu Eletu Way, Osapa London, Lekki, Lagos', 6.43836, 3.50872),
  ('Spar', 'Victoria Island', '47 Adeola Odeku Street, Victoria Island, Lagos', 6.43010, 3.42060),
  ('Spar', 'Ikeja GRA', 'Airport Road, Ikeja GRA, Lagos', 6.58479, 3.33348),
  ('Spar', 'Lekki (Palm Springs Road)', 'Palm Springs Road, Ikate, Lekki, Lagos', 6.43956, 3.49586),
  ('Prince Ebeano', 'Lekki Phase 1', '9 Admiralty Way, Lekki Phase 1, Lagos', 6.44748, 3.47042),
  ('Prince Ebeano', 'Oniru (T.F. Kuboye Road)', 'T.F. Kuboye Road, Oniru, Lekki, Lagos', 6.42916, 3.45899),
  ('Prince Ebeano', 'Chevron', '10 Chevron Drive, Lekki, Lagos', 6.45544, 3.53008),
  ('Grand Square', 'Victoria Island', '8a Adetokunbo Ademola Street, Victoria Island, Lagos', 6.43795, 3.43029),
  ('HubMart', 'Victoria Island', 'Victoria Island, near Adeola Odeku Street, Lagos', 6.43100, 3.41727),
  ('Addide', 'Ikorodu', 'Owutu-Isawo Road, Ikorodu, Lagos', 6.63993, 3.48060)
) AS b(chain, label, address, lat, lng)
JOIN public.supermarkets s ON s.name = b.chain
ON CONFLICT (supermarket_id, label) DO NOTHING;
