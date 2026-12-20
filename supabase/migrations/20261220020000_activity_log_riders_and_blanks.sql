-- Activity log fixes: rider sign-ups no longer also show as "Created a
-- customer account" (every login gets a customer row automatically), and
-- empty old values show as "none".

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
    -- Every login gets a customer row; riders are logged as riders by the API.
    IF EXISTS (
      SELECT 1 FROM auth.users AS u WHERE u.id = NEW.id AND u.raw_user_meta_data ->> 'role' = 'rider'
    ) THEN
      RETURN NEW;
    END IF;
    INSERT INTO public.activity_log (user_id, user_role, user_name, kind, summary)
    VALUES (NEW.id, 'customer', NEW.full_name, 'signed_up', 'Created a customer account');
    RETURN NEW;
  END IF;

  IF NEW.full_name IS DISTINCT FROM OLD.full_name THEN
    changes := changes || format('name from "%s" to "%s"', coalesce(nullif(OLD.full_name, ''), 'none'), coalesce(nullif(NEW.full_name, ''), 'none'));
  END IF;
  IF NEW.phone IS DISTINCT FROM OLD.phone THEN
    changes := changes || format('phone from %s to %s', coalesce(nullif(OLD.phone, ''), 'none'), coalesce(nullif(NEW.phone, ''), 'none'));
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
