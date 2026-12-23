-- Scheduled announcements: a list of ready messages, and the days and
-- times (Lagos) the server sends the next one by itself. Turned on and off
-- in Admin (app_settings key scheduled_messages_on, off by default).

CREATE TABLE IF NOT EXISTS public.scheduled_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audience text NOT NULL CHECK (audience IN ('customers', 'riders')),
  sort integer NOT NULL DEFAULT 0,
  title text NOT NULL CHECK (length(title) BETWEEN 3 AND 80),
  body text NOT NULL CHECK (length(body) BETWEEN 3 AND 500),
  active boolean NOT NULL DEFAULT true,
  last_sent_at timestamptz,
  sent_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.scheduled_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audience text NOT NULL CHECK (audience IN ('customers', 'riders')),
  days smallint[] NOT NULL CHECK (cardinality(days) BETWEEN 1 AND 7 AND days <@ ARRAY[0,1,2,3,4,5,6]::smallint[]),
  send_time time NOT NULL CHECK (send_time BETWEEN '07:00' AND '20:00'),
  active boolean NOT NULL DEFAULT true,
  last_sent_on date,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.scheduled_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheduled_slots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.scheduled_messages FROM anon, authenticated;
REVOKE ALL ON TABLE public.scheduled_slots FROM anon, authenticated;

INSERT INTO public.scheduled_messages (audience, sort, title, body) VALUES
  ('customers', 1, 'Send it, don''t carry it 📦', 'Need something picked up across Lagos? Book a HOKADA rider in seconds and track it live.'),
  ('customers', 2, 'Forgot something at home? 🔑', 'Keys, charger, documents — a HOKADA rider can bring it to you. Open HOKADA to book.'),
  ('customers', 3, 'We''ll shop for you 🛒', 'Tell us what to buy and where. A HOKADA rider gets it and brings it to your door.'),
  ('customers', 4, 'Lunch run? 🍲', 'Send a rider to pick up your food or market items. Track every step in the app.'),
  ('customers', 5, 'Watch it move 📍', 'Every HOKADA delivery shows live on the map, from pickup to your door.'),
  ('customers', 6, 'Weekend errands sorted 🛍️', 'Market, pharmacy, tailor — book a HOKADA rider and enjoy your Saturday.'),
  ('customers', 7, 'Selling online? 🧾', 'Send orders to your customers with HOKADA. Book, pay and track — all in one app.'),
  ('customers', 8, 'Sending a gift? 🎁', 'Surprise someone across Lagos today. A HOKADA rider will deliver it safely.'),
  ('customers', 9, 'Skip the traffic 🚦', 'Let a HOKADA rider beat the go-slow for you while you get on with your day.'),
  ('customers', 10, 'Top up your wallet 💳', 'Add money to your HOKADA wallet and book faster next time.'),
  ('customers', 11, 'Before the weekend ⏰', 'Get documents and parcels moving today. Book a HOKADA rider now.'),
  ('customers', 12, 'Pharmacy run 💊', 'Need medicine picked up? Send a HOKADA rider and stay home.'),
  ('customers', 13, 'Tell a friend 🧡', 'Know someone who sends things around Lagos? Share HOKADA with them: hokada.ng'),
  ('customers', 14, 'How did we do? ⭐', 'Rate your last rider in the app. It helps us keep HOKADA fast and friendly.'),
  ('customers', 15, 'Rainy day? ☔', 'Stay dry. Send a HOKADA rider for your errands today.'),
  ('riders', 1, 'Good morning, rider ☀️', 'Go online in HOKADA Rider to start getting jobs near you today.'),
  ('riders', 2, 'Lunch rush is coming 🍲', 'Customers are sending food and errands now. Go online to catch jobs.'),
  ('riders', 3, 'Evening rush 🚦', 'People are heading home and sending packages. Go online now.'),
  ('riders', 4, 'Stay online 📍', 'Jobs go to riders who are online nearby. Open HOKADA Rider now and then while you work.'),
  ('riders', 5, 'Withdraw any time 💸', 'Your earnings are yours. Withdraw to your bank from the Earnings tab whenever you want.'),
  ('riders', 6, 'Check your bank details 🏦', 'Make sure your bank details in HOKADA Rider are correct so your withdrawals arrive fast.'),
  ('riders', 7, 'Be quick ⚡', 'When a job comes in, accept it quickly so the customer isn''t left waiting.'),
  ('riders', 8, 'Safety first 🪖', 'Wear your helmet, ride carefully and don''t rush through traffic. You matter more than any job.'),
  ('riders', 9, 'Customers rate you ⭐', 'Be polite, call when you arrive and handle items with care. Good ratings help you get more jobs.'),
  ('riders', 10, 'Weekend jobs 🛍️', 'Saturdays are busy with market and shopping runs. Go online early.'),
  ('riders', 11, 'Charge up 🔋', 'Start the day with a full battery and data so you don''t miss any jobs.'),
  ('riders', 12, 'Invite a rider 🤝', 'Know someone with a bicycle, scooter or motorcycle? Tell them to join at hokada.ng/rider'),
  ('riders', 13, 'Arrived? Let them know 📞', 'Call or message the customer when you reach pickup and drop-off. It makes everything faster.'),
  ('riders', 14, 'Done for the day? 🌙', 'Remember to go offline in HOKADA Rider when you stop working.'),
  ('riders', 15, 'Thank you, rider 🧡', 'Thanks for moving Lagos with HOKADA this week. See you online tomorrow.');

-- 0 = Sunday … 6 = Saturday
INSERT INTO public.scheduled_slots (audience, days, send_time) VALUES
  ('customers', '{1}', '11:00'),
  ('customers', '{3}', '17:30'),
  ('customers', '{5}', '16:00'),
  ('customers', '{6}', '10:00'),
  ('riders', '{1,2,3,4,5}', '07:00'),
  ('riders', '{2,4}', '11:30'),
  ('riders', '{1,3,5}', '16:30'),
  ('riders', '{4}', '14:00'),
  ('riders', '{6}', '08:00'),
  ('riders', '{0}', '19:00');
