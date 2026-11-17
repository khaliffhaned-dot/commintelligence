-- Outreach: a per-organisation media list and pitch tracker, linked to stored coverage.
-- Contacts are personal data (PDPA): only business fields are kept, every row belongs to one organisation, and rows can be deleted.
CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  outlet TEXT,
  email TEXT,
  beat TEXT,                       -- topic or sector the journalist covers
  notes TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contacts_org ON contacts (org_id, name);

CREATE TABLE IF NOT EXISTS pitches (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  contact_id TEXT,                 -- may be NULL if the contact was deleted
  subject TEXT NOT NULL,
  campaign TEXT,
  status TEXT NOT NULL DEFAULT 'Drafted',   -- Drafted | Sent | Replied | Covered | Declined
  sent_at INTEGER,
  followup_at INTEGER,             -- unix seconds; drives the "follow-up due" list
  coverage_url TEXT,               -- the resulting article, if any
  coverage_item_id TEXT,           -- items.id when coverage_url matches a stored article
  notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pitches_org ON pitches (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pitches_contact ON pitches (contact_id);
