-- Rider levels HOKADA sets by hand (which riders may handle bigger shopping).
-- Stored as one setting: { "<rider id>": "starter" | "trusted" | "top" }.
ALTER TABLE public.app_settings DROP CONSTRAINT IF EXISTS app_settings_key_check;
ALTER TABLE public.app_settings
  ADD CONSTRAINT app_settings_key_check CHECK (key IN ('rider_verification_required', 'rider_level_overrides'));
