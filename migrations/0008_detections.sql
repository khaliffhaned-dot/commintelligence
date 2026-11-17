-- Image authenticity checks (AI-generated / deepfake detection). The image itself is never stored: only a SHA-256 of the
-- file, its size and the detector's scores, so each verdict has an audit trail without keeping people's photos.
CREATE TABLE IF NOT EXISTS detections (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  user_id TEXT,
  provider TEXT,                   -- NULL when no detector was configured and only metadata was checked
  file_sha256 TEXT NOT NULL,
  file_bytes INTEGER NOT NULL,
  ai_score REAL,                   -- 0..1, higher = more likely AI-generated
  deepfake_score REAL,             -- 0..1, higher = more likely a face deepfake
  verdict TEXT NOT NULL,           -- likely_ai | inconclusive | no_strong_signals | declared_ai | not_checked
  c2pa INTEGER NOT NULL DEFAULT 0, -- Content Credentials manifest found (not cryptographically verified)
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_detections_org ON detections (org_id, created_at DESC);
