-- Clippings library: one place for the print, broadcast, video, audio, social and web clippings a team keeps for a client.
-- A clipping is a record with where, when and what, plus figures people entered (with their source) and a tag people set.
-- It can link to an audio or video transcript (audio_transcripts) and to a Verify case file (verification_cases).
-- Backward compatible: a new table only.
CREATE TABLE IF NOT EXISTS clippings (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  client_id TEXT,
  campaign_id TEXT,
  kind TEXT NOT NULL,                     -- print | tv | radio | video | audio | social | web | other
  title TEXT NOT NULL,
  outlet TEXT,
  programme TEXT,                         -- a TV or radio programme or slot
  section TEXT,                           -- print: page, section or supplement
  aired_at TEXT,                          -- when it ran or was published (ISO date or date and time)
  duration_sec INTEGER,
  language TEXT NOT NULL DEFAULT 'unknown',
  url TEXT,                               -- recorded, never fetched
  audience_figure INTEGER,                -- entered by a person: circulation, viewers, listeners
  audience_source TEXT,                   -- where that number came from (required with a figure)
  sentiment TEXT,                         -- Positive | Neutral | Negative, set by a person
  sentiment_set_by TEXT,
  ai_summary TEXT,                        -- copied from the transcript's AI summary: an estimate, labelled as one
  ai_topics TEXT,
  transcript_id TEXT,
  case_id TEXT,
  file_name TEXT,
  file_sha256 TEXT,                       -- of a file the person holds locally: it identifies the file, it does not prove its origin
  notes TEXT,
  created_by TEXT,
  created_by_name TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_clippings_org ON clippings (org_id, aired_at DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_clippings_client ON clippings (org_id, client_id);
