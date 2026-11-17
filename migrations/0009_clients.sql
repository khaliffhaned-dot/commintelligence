-- Clients (the companies an agency works for), stored per organisation so the whole team sees the same list.
-- Before this they lived only in each person's browser (localStorage), so they were not shared and could be lost.
CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  industry TEXT,
  logo_data_url TEXT,              -- small data: URL only (png/jpeg/webp/gif); never an external address
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_clients_org ON clients (org_id, name);
