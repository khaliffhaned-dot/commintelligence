-- Newsroom media kit: press photos, logos and fact sheets an organisation offers journalists on its public newsroom (/n/<slug>).
-- The bytes live in R2 (binding REPORTS) under "<org_id>/media/<id>"; this table holds what is known about each file.
-- A file with no post_id is part of the general media kit, shown on the newsroom index. A file attached to a release is shown,
-- and served, only while that release is published, so an embargoed photo is not public before its release is.
CREATE TABLE IF NOT EXISTS media_files (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  file_name TEXT NOT NULL,            -- the name a journalist's download gets (its extension always matches the real type)
  caption TEXT,
  content_type TEXT NOT NULL,         -- from the file's bytes, never from what the browser claimed
  size INTEGER NOT NULL,              -- bytes
  sha256 TEXT NOT NULL,               -- hex fingerprint of the stored bytes (also the public ETag)
  post_id TEXT,                       -- optional: the newsroom_posts release it belongs to
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_media_files_org ON media_files (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_files_post ON media_files (org_id, post_id);
