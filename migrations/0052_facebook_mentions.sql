-- Facebook Page mentions. An organisation connects a client's Facebook Page (with a Page access token the client or the owner supplies)
-- and PRVAIL reads the posts and comments that tag the Page, through the Graph API /{page-id}/tagged edge.
-- Private to one organisation and client, so it is NOT stored in the shared social_posts table.
CREATE TABLE IF NOT EXISTS fb_pages (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  page_id TEXT NOT NULL,                  -- Meta's Page ID (digits)
  page_name TEXT,
  token_enc TEXT NOT NULL,                -- the Page access token, AES-GCM encrypted (MFA_ENCRYPTION_KEY); never returned by the API
  include_in_coverage INTEGER NOT NULL DEFAULT 1,
  mention_count INTEGER NOT NULL DEFAULT 0,
  last_checked_at INTEGER,
  last_error TEXT,                        -- the last Graph API error, shortened, so the owner can see an expired token
  created_by TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (org_id, page_id)
);
CREATE INDEX IF NOT EXISTS idx_fb_pages_org ON fb_pages (org_id, client_id);

-- Text, link and time only. No author names or IDs; digit runs that look like phone numbers and e-mail addresses are blanked.
-- Deleted after 14 days, like the other social channels.
CREATE TABLE IF NOT EXISTS fb_mentions (
  id TEXT PRIMARY KEY,                    -- hash of the page and the Graph object id
  org_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  text TEXT NOT NULL,
  url TEXT,
  published_at INTEGER NOT NULL,
  fetched_at INTEGER NOT NULL,
  sector TEXT,
  sentiment TEXT,
  audience TEXT,
  risk TEXT,
  risk_conf INTEGER,
  classified INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_fb_mentions_org ON fb_mentions (org_id, client_id, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_fb_mentions_pending ON fb_mentions (classified, published_at DESC);
