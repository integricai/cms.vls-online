-- Vault-only course description. Not overwritten by Zenler sync.

ALTER TABLE courses
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
