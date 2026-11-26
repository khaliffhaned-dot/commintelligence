-- Live crisis alerts (see docs/LIVE-ALERTS.md). One row per organisation + client + article: a new article that mentions one of the
-- organisation's clients and is tagged Negative, or carries a risk flag at or above the organisation's threshold.
-- Written by functions/_lib/livealerts.js when LIVE_ALERTS=on; unused (and empty) otherwise.
CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  client_name TEXT NOT NULL,
  item_id TEXT NOT NULL,                  -- items.id (the shared news archive)
  reason TEXT NOT NULL,                   -- negative | risk | negative+risk
  title TEXT NOT NULL,
  url TEXT,
  source TEXT,
  published_at INTEGER,
  sentiment TEXT,
  risk TEXT,
  risk_conf INTEGER,
  created_at INTEGER NOT NULL,
  webhooks INTEGER NOT NULL DEFAULT 0,    -- how many webhooks the alert was sent to
  emailed INTEGER NOT NULL DEFAULT 0,     -- 1 once it went out in an alert email
  UNIQUE (org_id, client_id, item_id)     -- the idempotency key: K2 delivers at least once
);
CREATE INDEX IF NOT EXISTS idx_alerts_org ON alerts (org_id, created_at DESC);
