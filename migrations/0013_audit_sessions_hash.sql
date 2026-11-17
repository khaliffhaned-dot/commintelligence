-- Security hardening: an audit trail, richer sessions (device, last use) and a password-hash version.

-- Who did what, per organisation. Owners can read their own organisation's log. Network addresses are stored masked.
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,              -- 'system' for events that belong to no organisation (e.g. site-wide lockouts)
  user_id TEXT,
  actor TEXT,                        -- the person's email at the time, so the entry still reads well after they are removed
  action TEXT NOT NULL,              -- e.g. login.success, team.remove, history.load
  target TEXT,
  detail TEXT,
  ip TEXT,                           -- masked
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_org ON audit_log (org_id, created_at DESC);

-- Sessions: remember the device and last use so people can see and revoke them; created_at also drives the absolute limit.
ALTER TABLE sessions ADD COLUMN last_used_at INTEGER;
ALTER TABLE sessions ADD COLUMN user_agent TEXT;
ALTER TABLE sessions ADD COLUMN ip TEXT;                       -- masked
UPDATE sessions SET last_used_at = created_at WHERE last_used_at IS NULL;

-- 0 = PBKDF2 of the password; 1 = PBKDF2 of HMAC(PASSWORD_PEPPER, password). Version 0 accounts upgrade at their next sign-in.
ALTER TABLE users ADD COLUMN hash_version INTEGER NOT NULL DEFAULT 0;
