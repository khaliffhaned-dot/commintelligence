-- Claim Check history: every check is kept per organisation so results are reproducible, reviewable and auditable.
-- The result is also written to R2 as an immutable snapshot; content_hash is the SHA-256 of that snapshot so any later change is detectable.
CREATE TABLE IF NOT EXISTS claim_checks (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_by TEXT,                    -- email of the person who ran it
  claim TEXT NOT NULL,
  verdict TEXT NOT NULL,              -- Supported | Contradicted | Mixed | Unverified (what the system said)
  confidence TEXT,
  risk TEXT,
  risk_reason TEXT,
  reasoning TEXT,
  evidence_json TEXT NOT NULL,        -- the headlines the verdict was based on
  spread_json TEXT NOT NULL,
  supporting_json TEXT NOT NULL,
  contradicting_json TEXT NOT NULL,
  corpus_articles INTEGER,
  corpus_oldest INTEGER,
  model TEXT,
  prompt_version TEXT,
  content_hash TEXT,
  snapshot_key TEXT,
  created_at INTEGER NOT NULL,
  -- Human review. The system verdict above is never edited; a reviewer's decision is recorded beside it.
  review_status TEXT NOT NULL DEFAULT 'pending',   -- pending | confirmed | overridden
  final_verdict TEXT,
  review_note TEXT,
  reviewed_by TEXT,
  reviewed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_claim_checks_org ON claim_checks (org_id, created_at DESC);
