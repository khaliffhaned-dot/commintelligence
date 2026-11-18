-- 1) Risk flags (scam / impersonation / racial hatred / other harm). Advisory only: nothing is hidden or acted on automatically.
--    risk is NULL until the item has been assessed; 'none' when assessed and clean. risk_conf is the model's confidence, 0-100.
ALTER TABLE items ADD COLUMN risk TEXT;
ALTER TABLE items ADD COLUMN risk_conf INTEGER;
ALTER TABLE social_posts ADD COLUMN risk TEXT;
ALTER TABLE social_posts ADD COLUMN risk_conf INTEGER;
-- Flags below this confidence are not shown for the organisation (its own threshold, owner-editable).
ALTER TABLE orgs ADD COLUMN risk_min_conf INTEGER NOT NULL DEFAULT 60;
CREATE INDEX IF NOT EXISTS idx_items_risk ON items (published_at DESC) WHERE risk IS NOT NULL AND risk != 'none';
CREATE INDEX IF NOT EXISTS idx_social_risk ON social_posts (published_at DESC) WHERE risk IS NOT NULL AND risk != 'none';

-- 2) Client WhatsApp Business channel. Private to one organisation and client, so it is NOT stored in the shared social_posts table.
--    A connection is 'pending' until the owner proves control of the number by sending its pairing code to it (see _lib/whatsapp.js).
CREATE TABLE IF NOT EXISTS wa_connections (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  phone_number_id TEXT NOT NULL UNIQUE,   -- Meta's phone number ID (not the phone number itself)
  label TEXT,
  pairing_code TEXT,                      -- NULL once active
  include_in_coverage INTEGER NOT NULL DEFAULT 1,
  message_count INTEGER NOT NULL DEFAULT 0,
  last_message_at INTEGER,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  activated_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_wa_conn_org ON wa_connections (org_id, client_id);

-- Message text and time only. No phone numbers, WhatsApp IDs or names; the id is a hash of the provider's message id.
-- Deleted after 14 days, like the other social channels.
CREATE TABLE IF NOT EXISTS wa_messages (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  text TEXT NOT NULL,
  published_at INTEGER NOT NULL,
  fetched_at INTEGER NOT NULL,
  sector TEXT,
  sentiment TEXT,
  audience TEXT,
  risk TEXT,
  risk_conf INTEGER,
  classified INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_wa_msgs_org ON wa_messages (org_id, client_id, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_msgs_pending ON wa_messages (classified, published_at DESC);
