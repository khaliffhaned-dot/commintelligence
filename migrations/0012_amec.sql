-- AMEC (Barcelona Principles / Integrated Evaluation Framework) support:
--  1. objectives and pitches can belong to one client, so each client has its own targets, inputs and activities;
--  2. indicators and their dated values: the out-take, outcome and impact measures that cannot be read from coverage
--     (survey results, enquiries, web visits, sales) and are entered by people, with a source note;
--  3. tag reviews: an organisation's corrections of the AI's sentiment, sector and audience tags, used both to show how
--     accurate the AI tags are and to correct that organisation's own numbers.

ALTER TABLE objectives ADD COLUMN client_id TEXT;
CREATE INDEX IF NOT EXISTS idx_objectives_client ON objectives (org_id, client_id);

ALTER TABLE pitches ADD COLUMN client_id TEXT;
CREATE INDEX IF NOT EXISTS idx_pitches_client ON pitches (org_id, client_id);

CREATE TABLE IF NOT EXISTS indicators (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  client_id TEXT,                  -- NULL = an organisation-level indicator
  stage TEXT NOT NULL,             -- input | activity | outtake | outcome | impact
  name TEXT NOT NULL,
  unit TEXT,
  comparator TEXT,                 -- atleast | atmost (with target)
  target REAL,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_indicators_org ON indicators (org_id, client_id, stage);

CREATE TABLE IF NOT EXISTS indicator_values (
  id TEXT PRIMARY KEY,
  indicator_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  value REAL NOT NULL,
  on_date TEXT NOT NULL,           -- YYYY-MM-DD the value applies to
  note TEXT,                       -- where the number came from
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_indicator_values ON indicator_values (indicator_id, on_date DESC);

CREATE TABLE IF NOT EXISTS tag_reviews (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  item_kind TEXT NOT NULL,         -- news | social
  item_id TEXT NOT NULL,
  field TEXT NOT NULL,             -- sentiment | sector | audience
  ai_value TEXT,                   -- what the AI had tagged when it was reviewed
  reviewer_value TEXT NOT NULL,
  reviewer_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tag_reviews_unique ON tag_reviews (org_id, item_kind, item_id, field);
CREATE INDEX IF NOT EXISTS idx_tag_reviews_org ON tag_reviews (org_id, field);
