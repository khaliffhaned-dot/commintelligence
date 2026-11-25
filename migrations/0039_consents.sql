-- A record of what each person agreed to, when, and which wording they saw. Terms and privacy are required to sign up; marketing is a separate, optional choice.
-- Rows are only added, never changed: a later change of mind is a new row.
CREATE TABLE IF NOT EXISTS consents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('terms_privacy', 'marketing')),
  granted INTEGER NOT NULL CHECK (granted IN (0, 1)),
  version TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_consents_user ON consents(user_id, kind, created_at);
