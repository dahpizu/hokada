-- Let Admin save the "Automatic messages" switch (scheduled_messages_on) and
-- the offline rider reminder settings (offline_rider_reminders). Until now the
-- key check refused both, so the switch never stayed on.
ALTER TABLE public.app_settings DROP CONSTRAINT IF EXISTS app_settings_key_check;
ALTER TABLE public.app_settings
  ADD CONSTRAINT app_settings_key_check
  CHECK (key IN (
    'rider_verification_required',
    'rider_level_overrides',
    'pet_riders',
    'pricing',
    'scheduled_messages_on',
    'offline_rider_reminders'
  ));
