-- Webinar alert sign-ups (the webinars hub form) are kept apart from the general newsletter.

ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS webinar_alerts_subscribed BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS webinar_alerts_subscribed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS customers_webinar_alerts_subscribed_idx
  ON customers (webinar_alerts_subscribed);
