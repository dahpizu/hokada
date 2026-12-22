-- Notification history: every notification HOKADA sends is also kept here,
-- so customers, riders and admins can see what happened in the app (the bell),
-- even if notifications were off on their phone.
--
-- user_id NULL = for everyone in that app (announcements to all customers or
-- riders, and admin alerts, which every admin sees).
-- Only the API (service role) reads and writes this table.

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app text NOT NULL CHECK (app IN ('customer', 'rider', 'admin')),
  user_id uuid REFERENCES auth.users (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) <= 200),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 1000),
  url text CHECK (url IS NULL OR char_length(url) <= 500),
  tag text CHECK (tag IS NULL OR char_length(tag) <= 200),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notifications_user_recent
  ON public.notifications (app, user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_broadcast_recent
  ON public.notifications (app, created_at DESC)
  WHERE user_id IS NULL;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notifications FROM anon, authenticated;
