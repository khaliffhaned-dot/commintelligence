-- Team workflow (ported from the Veer prototype): campaigns, tasks, notes and step-by-step approvals.
CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  client_id TEXT,
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active',  -- planning | active | closed
  starts_on TEXT,                          -- YYYY-MM-DD
  ends_on TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_campaigns_org ON campaigns (org_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  campaign_id TEXT,
  title TEXT NOT NULL,
  description TEXT,
  assignee_id TEXT,
  due_on TEXT,                             -- YYYY-MM-DD
  status TEXT NOT NULL DEFAULT 'todo',     -- todo | doing | done
  link_url TEXT,                           -- an article or page the task is about
  created_by TEXT,
  created_at INTEGER NOT NULL,
  completed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_tasks_org ON tasks (org_id, status, due_on);
CREATE INDEX IF NOT EXISTS idx_tasks_campaign ON tasks (org_id, campaign_id);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,               -- campaign | task | contact | pitch
  entity_id TEXT NOT NULL,
  body TEXT NOT NULL,
  author_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notes_entity ON notes (org_id, entity_type, entity_id, created_at);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  campaign_id TEXT,
  title TEXT NOT NULL,
  body TEXT,
  status TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | changes_requested | rejected | cancelled
  requested_by TEXT,
  created_at INTEGER NOT NULL,
  closed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_approvals_org ON approvals (org_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS approval_steps (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  approval_id TEXT NOT NULL,
  step_order INTEGER NOT NULL,
  approver_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | changes_requested | rejected
  comment TEXT,
  decided_at INTEGER,
  UNIQUE (approval_id, step_order)
);
CREATE INDEX IF NOT EXISTS idx_approval_steps ON approval_steps (org_id, approval_id, step_order);

-- Where each media contact came from, and when someone last checked it is still right.
ALTER TABLE contacts ADD COLUMN source_note TEXT;          -- e.g. "Byline on The Edge, 12 Nov"
ALTER TABLE contacts ADD COLUMN source_url TEXT;
ALTER TABLE contacts ADD COLUMN verified_at INTEGER;
ALTER TABLE contacts ADD COLUMN verified_by TEXT;
ALTER TABLE contacts ADD COLUMN languages TEXT;            -- free text, e.g. "BM, EN"
ALTER TABLE contacts ADD COLUMN location TEXT;
ALTER TABLE contacts ADD COLUMN do_not_contact INTEGER NOT NULL DEFAULT 0;

-- Client report links: a frozen copy of a saved report, opened by a secret link until it expires or is revoked.
CREATE TABLE IF NOT EXISTS report_shares (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  snapshot_key TEXT NOT NULL,              -- the R2 key of the saved report, <org_id>/<iso>.json
  title TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,         -- sha-256 of the link token; the raw token is shown once
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  views INTEGER NOT NULL DEFAULT 0,
  last_viewed_at INTEGER,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_report_shares_org ON report_shares (org_id, created_at DESC);
