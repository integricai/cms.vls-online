-- Which production Cloudflare redirect list a Vault redirect lives in.
-- NULL means the main production list (vertex_learning_solutions_redirects).
-- Imported rows from other managed lists (storyblok_legacy_redirects) keep
-- that list's name here, so publishing them updates the list they came from.

ALTER TABLE site_redirects ADD COLUMN IF NOT EXISTS production_list TEXT;
