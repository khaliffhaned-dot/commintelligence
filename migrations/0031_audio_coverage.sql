-- Audio coverage: broadcast and podcast clips with their transcripts, and the brand mentions found in them.
-- Both tables carry org_id. The audio file itself lives in object storage under "<orgId>/audio/<id>" (audio_key).
CREATE TABLE IF NOT EXISTS audio_transcripts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  source TEXT NOT NULL,            -- station, programme or podcast name
  language TEXT NOT NULL DEFAULT 'en',
  duration_sec INTEGER NOT NULL DEFAULT 0,
  segments TEXT NOT NULL DEFAULT '[]',  -- JSON [{ start, end, text }] in time order
  audio_key TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audio_transcripts_org ON audio_transcripts (org_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audio_mentions (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  transcript_id TEXT NOT NULL,
  entity TEXT NOT NULL,
  context TEXT,
  start_sec REAL NOT NULL DEFAULT 0,
  sentiment TEXT,                  -- Positive | Neutral | Negative (an AI estimate)
  confidence REAL                  -- 0 to 1
);
CREATE INDEX IF NOT EXISTS idx_audio_mentions_tr ON audio_mentions (org_id, transcript_id, start_sec);
