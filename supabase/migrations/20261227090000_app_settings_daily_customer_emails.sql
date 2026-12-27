-- Let Admin save the on/off switch for the daily email to customers
-- (daily_customer_emails). Without this row the emails are on.
ALTER TABLE public.app_settings DROP CONSTRAINT IF EXISTS app_settings_key_check;
ALTER TABLE public.app_settings
  ADD CONSTRAINT app_settings_key_check
  CHECK (key IN (
    'rider_verification_required',
    'rider_level_overrides',
    'pet_riders',
    'pricing',
    'scheduled_messages_on',
    'offline_rider_reminders',
    'daily_customer_emails'
  ));
