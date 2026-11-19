-- Client lifecycle and access.
--   archived_at / archived_by : an archived client is hidden and stops collecting, and can be restored for 30 days; after that it is permanently deleted.
--   logo_key                   : the logo lives in R2 (<org>/logos/<client>), not inline in the database. Older rows keep logo_data_url until they are next changed.
--   restricted + client_access : a restricted client is visible only to organisation owners and to the people listed for it.
ALTER TABLE clients ADD COLUMN archived_at INTEGER;
ALTER TABLE clients ADD COLUMN archived_by TEXT;
ALTER TABLE clients ADD COLUMN logo_key TEXT;
ALTER TABLE clients ADD COLUMN restricted INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS client_access (
  org_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (client_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_client_access_user ON client_access (org_id, user_id);
CREATE INDEX IF NOT EXISTS idx_clients_archived ON clients (org_id, archived_at);

-- The 'viewer' role (read-only) needs no schema change: memberships.role and invites.role are plain text.
