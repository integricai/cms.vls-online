-- Free webinars. The Vault holds each session and its sign-ups. Storyblok holds only the page wording.

CREATE TABLE IF NOT EXISTS webinars (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  qualification TEXT NOT NULL DEFAULT 'ACCA',
  topic TEXT,
  summary TEXT NOT NULL DEFAULT '',
  webinar_date DATE NOT NULL,
  start_time TEXT NOT NULL DEFAULT '19:00',
  duration_minutes INTEGER NOT NULL DEFAULT 60,
  timezone TEXT NOT NULL DEFAULT 'Europe/London',
  -- Worked out from date, start time and timezone on every save, so queries can compare times.
  starts_at TIMESTAMPTZ NOT NULL,
  tutor_id INTEGER REFERENCES tutors(id) ON DELETE SET NULL,
  host_name TEXT,
  platform TEXT NOT NULL DEFAULT 'Zoom',
  joining_url TEXT,
  recording_url TEXT,
  course_name TEXT,
  course_url TEXT,
  seat_limit INTEGER NOT NULL DEFAULT 300,
  -- 'start', '1h' or '24h' before the start.
  registration_closes TEXT NOT NULL DEFAULT 'start',
  send_confirmation BOOLEAN NOT NULL DEFAULT TRUE,
  reminder_24h BOOLEAN NOT NULL DEFAULT TRUE,
  reminder_1h BOOLEAN NOT NULL DEFAULT TRUE,
  email_recording BOOLEAN NOT NULL DEFAULT TRUE,
  learning_points JSONB NOT NULL DEFAULT '[]'::jsonb,
  agenda JSONB NOT NULL DEFAULT '[]'::jsonb,
  featured BOOLEAN NOT NULL DEFAULT FALSE,
  hidden BOOLEAN NOT NULL DEFAULT FALSE,
  -- 'draft', 'published' or 'cancelled'. Full and completed are worked out from seats and time.
  status TEXT NOT NULL DEFAULT 'draft',
  published_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS webinars_starts_at_idx ON webinars (starts_at);
CREATE INDEX IF NOT EXISTS webinars_status_idx ON webinars (status);

CREATE TABLE IF NOT EXISTS webinar_registrations (
  id SERIAL PRIMARY KEY,
  webinar_id INTEGER NOT NULL REFERENCES webinars(id) ON DELETE CASCADE,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  first_name TEXT,
  last_name TEXT,
  stage TEXT,
  marketing_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  -- 'website' or 'vault'.
  source TEXT NOT NULL DEFAULT 'website',
  confirmation_sent_at TIMESTAMPTZ,
  reminder_24h_sent_at TIMESTAMPTZ,
  reminder_1h_sent_at TIMESTAMPTZ,
  recording_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (webinar_id, email)
);

CREATE INDEX IF NOT EXISTS webinar_registrations_customer_idx ON webinar_registrations (customer_id);
