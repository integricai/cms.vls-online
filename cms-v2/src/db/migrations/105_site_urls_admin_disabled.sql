-- Remember when an admin turned a sitemap URL off in Vault.
-- Publishing a story keeps a URL off only when an admin chose that.
-- A URL that was off because its story was a draft turns on when it is published.

ALTER TABLE site_urls ADD COLUMN IF NOT EXISTS admin_disabled BOOLEAN NOT NULL DEFAULT FALSE;

-- URLs that are off today keep their state. A row that is off only because its
-- story is still a draft is cleared by the next sync that sees the draft.
UPDATE site_urls SET admin_disabled = TRUE WHERE is_enabled = FALSE AND admin_disabled = FALSE;
