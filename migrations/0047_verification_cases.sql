-- Verify case files: a piece of media (a clipping, a clip, a post, an image, a document) put through a recorded review.
-- Evidence for a case is kept in evidence_entries (migration 0046, append-only) with subject_kind = 'case'.
-- Backward compatible: a new table only.
CREATE TABLE IF NOT EXISTS verification_cases (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  claim_check_id TEXT,                    -- optional link to the Claim Check that started it
  title TEXT NOT NULL,
  media_type TEXT NOT NULL,               -- print_clipping | broadcast_clip | web_article | social_post | image | video | audio | document | other
  source_name TEXT,
  source_url TEXT,                        -- recorded, never fetched
  captured_at TEXT,
  claim_text TEXT,
  excerpt TEXT,
  language TEXT NOT NULL DEFAULT 'unknown',
  status TEXT NOT NULL DEFAULT 'unverified',          -- unverified | in_review | corroborated | disputed | inconclusive
  evidence_strength TEXT NOT NULL DEFAULT 'unassessed', -- unassessed | limited | moderate | strong
  conclusion_note TEXT,
  created_by TEXT,
  created_by_name TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  reviewed_by TEXT,
  reviewed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_verification_cases_org ON verification_cases (org_id, updated_at DESC);
