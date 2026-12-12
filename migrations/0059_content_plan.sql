-- Content calendar: planned posts per client. Plan and draft only: nothing here is ever posted from the app.
CREATE TABLE IF NOT EXISTS content_plan (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL,
    client_id TEXT,
    campaign_id TEXT,
    title TEXT NOT NULL,
    channel TEXT NOT NULL DEFAULT 'other',
    planned_on TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'idea',
    owner TEXT,
    caption TEXT,
    notes TEXT,
    created_by TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_content_plan_org_date ON content_plan (org_id, planned_on);
CREATE INDEX IF NOT EXISTS idx_content_plan_campaign ON content_plan (org_id, campaign_id);
