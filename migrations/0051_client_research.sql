-- Online research on a client (company, person, party, NGO, ...): what the AI read from the client's own site, public news and an encyclopedia.
-- Tenant table (org_id). One row per client, replaced when the research is run again. Backward compatible: a new table only.
CREATE TABLE IF NOT EXISTS client_research (
  client_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  result TEXT NOT NULL,            -- JSON: { kind, summary, people, alsoKnownAs, watch, risks, sources[] }
  model TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_client_research_org ON client_research (org_id);
