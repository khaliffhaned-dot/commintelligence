-- Audit trail for /api/vision/analyze (machine endpoint, bearer-authenticated).
-- Until now the table was created at request time by a GET to that route, outside version control, so a fresh environment
-- had no table and the audit insert failed silently. This brings it under migrations. IF NOT EXISTS keeps it safe where the
-- route already created it (production): the columns below are identical to what the route made.
CREATE TABLE IF NOT EXISTS vision_analyses (
  id TEXT PRIMARY KEY,
  image_source TEXT,            -- the URL, or the first 500 characters of a data URI
  mode TEXT NOT NULL,           -- caption | query | detect | point | deep | ai_check | full
  result TEXT NOT NULL,         -- the analysis, as JSON
  model TEXT,
  created_at TEXT NOT NULL      -- ISO 8601
);

-- For pruning and for "most recent first".
CREATE INDEX IF NOT EXISTS idx_vision_analyses_created ON vision_analyses(created_at);
