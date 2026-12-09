-- WhatsApp alert recipients: people an organisation owner has added to receive live brand alerts as WhatsApp template messages.
-- The number is stored encrypted (MFA_ENCRYPTION_KEY), with a hash to stop duplicates and the last four digits to show in the list.
-- opted_in_at / opted_in_by record the owner's confirmation that the person agreed to receive alerts (WhatsApp's opt-in rule).
CREATE TABLE IF NOT EXISTS wa_alert_recipients (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  label TEXT,
  phone_enc TEXT NOT NULL,
  phone_hash TEXT NOT NULL,
  phone_last4 TEXT NOT NULL,
  opted_in_at INTEGER NOT NULL,
  opted_in_by TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (org_id, phone_hash)
);
CREATE INDEX IF NOT EXISTS idx_wa_alert_recipients_org ON wa_alert_recipients (org_id);
ALTER TABLE alerts ADD COLUMN whatsapped INTEGER NOT NULL DEFAULT 0;   -- 1 once it went out as a WhatsApp alert
