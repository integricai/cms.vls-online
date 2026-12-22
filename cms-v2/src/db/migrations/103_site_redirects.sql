-- Redirects managed from Vault → Settings → Redirects.
-- One row per old path. The Vault publishes each row to a Cloudflare Bulk
-- Redirect list per environment (staging host and production host) and keeps
-- the live flags here, so the screen can show green (production), amber
-- (staging only) or red (disabled / not published).

CREATE TABLE IF NOT EXISTS site_redirects (
  id                       SERIAL PRIMARY KEY,
  source_path              TEXT NOT NULL UNIQUE,
  target_url               TEXT NOT NULL,
  status_code              INTEGER NOT NULL DEFAULT 301,
  preserve_query           BOOLEAN NOT NULL DEFAULT TRUE,
  subpath_matching         BOOLEAN NOT NULL DEFAULT FALSE,
  preserve_path_suffix     BOOLEAN NOT NULL DEFAULT FALSE,
  enabled                  BOOLEAN NOT NULL DEFAULT TRUE,
  staging_live             BOOLEAN NOT NULL DEFAULT FALSE,
  production_live          BOOLEAN NOT NULL DEFAULT FALSE,
  staging_published_at     TIMESTAMPTZ,
  production_published_at  TIMESTAMPTZ,
  last_error               TEXT,
  created_by               TEXT,
  updated_by               TEXT,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT site_redirects_status_code_check CHECK (status_code IN (301, 302))
);
