-- Campaign drafting: one brand voice per organisation, and a record of every draft that was generated.
-- Both tables carry org_id from the start. Times are unix seconds, like the rest of the schema.
CREATE TABLE IF NOT EXISTS brand_voice (
  org_id TEXT PRIMARY KEY,
  tone TEXT,
  banned_words TEXT,               -- JSON array of words and phrases never to use
  reading_level TEXT,
  examples TEXT,                   -- JSON array of past on-brand copy, used as examples
  updated_by TEXT,
  updated_at INTEGER NOT NULL
);

-- One row per generation. `model` stays here for the audit trail and is never sent to the browser.
CREATE TABLE IF NOT EXISTS draft_history (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  user_id TEXT,
  brief TEXT NOT NULL,
  language TEXT NOT NULL,
  quality TEXT NOT NULL,
  model TEXT,
  variants TEXT NOT NULL,          -- JSON array of { headline, body, cta, hashtags }
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_draft_history_org ON draft_history (org_id, created_at DESC);
