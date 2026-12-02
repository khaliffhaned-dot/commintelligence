-- Four additions: scoped read-only API keys, spike alert rules and their events, and an append-only evidence log for Verify.
-- Backward compatible: new tables only.

-- API keys. The key itself (prv_...) is shown once and only its SHA-256 is stored. A key reads coverage and nothing else.
CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,                 -- the first characters, so a key can be recognised in a list
  key_hash TEXT NOT NULL UNIQUE,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_api_keys_org ON api_keys (org_id);

-- Spike rules: fire when the stories naming a client in the last window_hours reach multiplier x the usual for that window (and min_count).
CREATE TABLE IF NOT EXISTS spike_rules (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  name TEXT NOT NULL,
  window_hours INTEGER NOT NULL DEFAULT 6,
  multiplier REAL NOT NULL DEFAULT 3,
  min_count INTEGER NOT NULL DEFAULT 5,
  cooldown_hours INTEGER NOT NULL DEFAULT 6,
  active INTEGER NOT NULL DEFAULT 1,
  last_fired_at INTEGER,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_spike_rules_org ON spike_rules (org_id, client_id);

-- Each firing keeps a snapshot of the rule as it was, so a later edit cannot change what an old alert meant.
CREATE TABLE IF NOT EXISTS spike_events (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  rule_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  client_name TEXT NOT NULL,
  story_count INTEGER NOT NULL,
  baseline REAL NOT NULL,
  rule_snapshot TEXT NOT NULL,
  fired_at INTEGER NOT NULL,
  acknowledged_at INTEGER,
  acknowledged_by TEXT,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_spike_events_org ON spike_events (org_id, fired_at DESC);

-- Evidence log for a Verify case: notes, sources, file hashes. Entries are added, never edited.
CREATE TABLE IF NOT EXISTS evidence_entries (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  subject_kind TEXT NOT NULL,           -- claim
  subject_id TEXT NOT NULL,
  kind TEXT NOT NULL,                   -- note | source | file | screenshot
  text TEXT,
  url TEXT,
  sha256 TEXT,                          -- of a file the analyst holds locally: it identifies the file, it does not prove where it came from
  filename TEXT,
  author_id TEXT,
  author_name TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_evidence_subject ON evidence_entries (org_id, subject_kind, subject_id, created_at);
CREATE TRIGGER IF NOT EXISTS evidence_no_update BEFORE UPDATE ON evidence_entries BEGIN SELECT RAISE(ABORT, 'evidence entries cannot be edited'); END;
