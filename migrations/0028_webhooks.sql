-- Webhooks: an organisation registers an HTTPS address and the events it wants; each event becomes a signed POST.
-- Both tables carry org_id from the start. The signing secret is stored encrypted (AES-GCM, MFA_ENCRYPTION_KEY) and is shown to the owner once.
CREATE TABLE IF NOT EXISTS webhooks (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  url TEXT NOT NULL,
  events TEXT NOT NULL,            -- JSON array of event names
  secret_enc TEXT NOT NULL,        -- encrypted signing secret
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  last_delivery_at INTEGER,
  last_status TEXT                 -- success | failed
);
CREATE INDEX IF NOT EXISTS idx_webhooks_org ON webhooks (org_id, active);

-- One row per event per webhook: what was sent, how it went, and when to try again.
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  webhook_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  event TEXT NOT NULL,
  payload TEXT NOT NULL,           -- the JSON body that is signed and sent
  status TEXT NOT NULL,            -- pending | success | retrying | failed
  attempts INTEGER NOT NULL DEFAULT 0,
  http_status INTEGER,
  error TEXT,
  next_attempt_at INTEGER,         -- unix seconds; set while status = retrying
  created_at INTEGER NOT NULL,
  delivered_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_wd_webhook ON webhook_deliveries (webhook_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wd_retry ON webhook_deliveries (status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_wd_org ON webhook_deliveries (org_id, created_at DESC);
