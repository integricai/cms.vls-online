-- Zoom auto-registration. A webinar can name a Zoom meeting (digits only, no spaces).
-- Each sign-up is then added to that meeting by API, and Zoom returns a joining link
-- for that person only, which the Vault emails instead of the shared link.
ALTER TABLE webinars ADD COLUMN IF NOT EXISTS zoom_meeting_id TEXT;

ALTER TABLE webinar_registrations ADD COLUMN IF NOT EXISTS zoom_registrant_id TEXT;
ALTER TABLE webinar_registrations ADD COLUMN IF NOT EXISTS zoom_join_url TEXT;
ALTER TABLE webinar_registrations ADD COLUMN IF NOT EXISTS zoom_registered_at TIMESTAMPTZ;
-- The last Zoom error for this person, cleared once they are registered.
ALTER TABLE webinar_registrations ADD COLUMN IF NOT EXISTS zoom_error TEXT;
