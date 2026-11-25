-- People who asked for early access from the landing page. No account exists yet; the site admin reads this list and sends invites.
-- One row per email address. `consent_version` names the wording they agreed to (see functions/_lib/consent.js).
CREATE TABLE IF NOT EXISTS waitlist (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL,
  consent_version TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  contacted_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_waitlist_created ON waitlist(created_at);
