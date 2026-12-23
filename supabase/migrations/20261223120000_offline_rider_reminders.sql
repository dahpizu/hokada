-- "Go online" reminders for offline riders: a third message list, and
-- when each rider was last reminded (so the interval and the daily limit set
-- in Admin hold per rider). Off until switched on in Admin.

ALTER TABLE public.scheduled_messages DROP CONSTRAINT IF EXISTS scheduled_messages_audience_check;
ALTER TABLE public.scheduled_messages
  ADD CONSTRAINT scheduled_messages_audience_check CHECK (audience IN ('customers', 'riders', 'offline_riders'));

ALTER TABLE public.rider_profiles
  ADD COLUMN IF NOT EXISTS offline_reminded_at timestamptz,
  ADD COLUMN IF NOT EXISTS offline_reminders_day date,
  ADD COLUMN IF NOT EXISTS offline_reminders_count smallint NOT NULL DEFAULT 0;

INSERT INTO public.scheduled_messages (audience, sort, title, body) VALUES
  ('offline_riders', 1, 'Jobs are coming in 📦', 'Customers are booking on HOKADA right now. Go online so the next job can be yours.'),
  ('offline_riders', 2, 'Ready to earn? 💸', 'Tap Go online in HOKADA Rider and start getting jobs near you.'),
  ('offline_riders', 3, 'You''re offline 😴', 'Riders who are online get the jobs. Open HOKADA Rider and go online.'),
  ('offline_riders', 4, 'Don''t miss the next job ⚡', 'Jobs go to riders who are online nearby. Switch on now.'),
  ('offline_riders', 5, 'Lagos is moving 🚦', 'People are sending packages and errands. Go online and join in.'),
  ('offline_riders', 6, 'Your ride is waiting 🛵', 'Got a free hour? Go online in HOKADA Rider and pick up a job or two.'),
  ('offline_riders', 7, 'A job nearby? 📍', 'Go online and see jobs close to you. You choose which ones to take.'),
  ('offline_riders', 8, 'Make today count 💪', 'Every delivery adds to your earnings. Go online in HOKADA Rider now.'),
  ('offline_riders', 9, 'Earn and withdraw 🏦', 'Earn today and withdraw to your bank whenever you want. Go online to start.'),
  ('offline_riders', 10, 'Errands waiting 🛒', 'Customers need shopping done. Go online to take errand jobs.'),
  ('offline_riders', 11, 'New jobs pop up ⏱️', 'When you''re online, new jobs come straight to your phone. Go online now.'),
  ('offline_riders', 12, 'Online means more jobs 📈', 'The more you''re online, the more jobs you can take. Switch on in HOKADA Rider.'),
  ('offline_riders', 13, 'Hello, rider 👋', 'We haven''t seen you online for a while. Open HOKADA Rider and go online when you''re ready.'),
  ('offline_riders', 14, 'Free right now? 🙌', 'Even an hour online can bring a job. Tap Go online in HOKADA Rider.'),
  ('offline_riders', 15, 'Customers need you 🧡', 'Someone in Lagos needs a delivery. Go online and help them out.'),
  ('offline_riders', 16, 'Start your shift 🌅', 'Ready to work? Open HOKADA Rider and tap Go online.'),
  ('offline_riders', 17, 'Stay in the game 🎯', 'Riders who go online often get more jobs. Switch on now.'),
  ('offline_riders', 18, 'Work your own hours ⏰', 'No fixed hours. Go online whenever you''re free — like now?'),
  ('offline_riders', 19, 'Deliveries near you 🗺️', 'Go online to see delivery and errand jobs around your area.'),
  ('offline_riders', 20, 'One tap to start ✅', 'Open HOKADA Rider and tap Go online. That''s it — jobs will come to you.');
