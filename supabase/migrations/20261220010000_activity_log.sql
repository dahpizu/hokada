-- Activity log: what customers, riders and admins change on their accounts,
-- for the Admin "Activity" page. Server only: no app user can read or write
-- it. Never holds NIN, photos or full account numbers (last 4 digits only).
-- Entries older than a year are deleted by the API.

CREATE TABLE IF NOT EXISTS public.activity_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Whose account it is about.
  user_id uuid,
  user_role text NOT NULL CHECK (user_role IN ('customer', 'rider', 'admin')),
  user_name text,
  -- Who did it: the person themselves, or an admin.
  by_admin boolean NOT NULL DEFAULT false,
  kind text NOT NULL CHECK (length(kind) BETWEEN 2 AND 40),
  summary text NOT NULL CHECK (length(summary) BETWEEN 2 AND 400)
);

CREATE INDEX IF NOT EXISTS activity_log_created_at_idx ON public.activity_log (created_at DESC);
CREATE INDEX IF NOT EXISTS activity_log_user_idx ON public.activity_log (user_id, created_at DESC);

ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.activity_log FROM anon, authenticated;
GRANT ALL ON TABLE public.activity_log TO service_role;

-- Customers save their profile straight from the app, so the database logs
-- those changes itself.
CREATE OR REPLACE FUNCTION public.log_customer_profile_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  changes text[] := ARRAY[]::text[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.activity_log (user_id, user_role, user_name, kind, summary)
    VALUES (NEW.id, 'customer', NEW.full_name, 'signed_up', 'Created a customer account');
    RETURN NEW;
  END IF;

  IF NEW.full_name IS DISTINCT FROM OLD.full_name THEN
    changes := changes || format('name from "%s" to "%s"', coalesce(OLD.full_name, ''), coalesce(NEW.full_name, ''));
  END IF;
  IF NEW.phone IS DISTINCT FROM OLD.phone THEN
    changes := changes || format('phone from %s to %s', coalesce(OLD.phone, 'none'), coalesce(NEW.phone, 'none'));
  END IF;
  IF array_length(changes, 1) > 0 THEN
    INSERT INTO public.activity_log (user_id, user_role, user_name, by_admin, kind, summary)
    VALUES (
      NEW.id, 'customer', NEW.full_name, auth.uid() IS NULL, 'profile_changed',
      left('Changed ' || array_to_string(changes, ', '), 400)
    );
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.log_customer_profile_change() FROM PUBLIC;
GRANT ALL ON FUNCTION public.log_customer_profile_change() TO service_role;

DROP TRIGGER IF EXISTS log_customer_profile_change ON public.customer_profiles;
CREATE TRIGGER log_customer_profile_change
  AFTER INSERT OR UPDATE ON public.customer_profiles
  FOR EACH ROW EXECUTE FUNCTION public.log_customer_profile_change();
