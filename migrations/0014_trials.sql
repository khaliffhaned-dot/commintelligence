-- Time-limited trial accounts.

-- An organisation on a trial stops working at this time (unix seconds). NULL = a normal, permanent account.
ALTER TABLE orgs ADD COLUMN trial_ends_at INTEGER;

-- One-time links the site admin hands out. Each creates one trial organisation. Only the SHA-256 of the link token is stored.
CREATE TABLE IF NOT EXISTS trial_invites (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT,                        -- who it is for, e.g. "Aisha (Edelman)"
  days INTEGER NOT NULL,             -- how long the trial lasts once the account is created
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,       -- the link itself must be used before this
  used_at INTEGER,
  org_id TEXT,                       -- the organisation it created
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_trial_invites_org ON trial_invites (org_id);
