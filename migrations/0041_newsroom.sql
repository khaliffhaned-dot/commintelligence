-- Newsroom: each organisation can publish a public page of its releases at /n/<slug>.
-- A member writes and submits a post; an owner approves and publishes it. Nothing is public until it is published.
CREATE TABLE IF NOT EXISTS newsrooms (
  org_id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,          -- the address: /n/<slug>
  name TEXT NOT NULL,
  about TEXT,
  contact_email TEXT,                 -- the press contact shown on the page (optional)
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS newsroom_posts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  client_id TEXT,                     -- optional: the client the release is about
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft', -- draft | pending | published
  created_by TEXT,
  submitted_at INTEGER,
  approved_by TEXT,
  published_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (org_id, slug)
);
CREATE INDEX IF NOT EXISTS idx_newsroom_posts_org ON newsroom_posts (org_id, status, published_at DESC);
