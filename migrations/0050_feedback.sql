-- Beta feedback: what a tester wrote from the Feedback button, with the screen they were on.
-- Tenant table (org_id): an organisation's own testers' words. The site admin reads them across organisations.
-- Backward compatible: a new table only.
CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  user_id TEXT,
  email TEXT,
  screen TEXT,
  rating INTEGER,                         -- 1 to 5, optional
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_feedback_created ON feedback (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_feedback_org ON feedback (org_id, created_at DESC);
