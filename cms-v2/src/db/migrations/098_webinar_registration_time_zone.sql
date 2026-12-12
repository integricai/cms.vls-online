-- The registrant's time zone from their browser (IANA name, e.g. 'Asia/Dubai').
-- Emails show the webinar time in this zone. NULL (Vault-added, older sign-ups) means UK time.
ALTER TABLE webinar_registrations ADD COLUMN IF NOT EXISTS time_zone TEXT;
