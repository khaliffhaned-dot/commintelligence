-- Owner sign-off on a saved measurement snapshot. The snapshot itself stays in object storage; this records who approved it, when, and a
-- fingerprint (SHA-256) of its content at that moment, so a later change to the file can be seen.
CREATE TABLE IF NOT EXISTS snapshot_approvals (
  org_id TEXT NOT NULL,
  snapshot_key TEXT NOT NULL,
  approved_by TEXT NOT NULL,       -- the approver's name or email
  approved_at INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  PRIMARY KEY (org_id, snapshot_key)
);
