-- Tenant column for vision analyses. Today only the platform's own machine caller writes them, so org_id stays NULL (a system record), but
-- the table is customer-shaped data (image addresses and what the model saw), and a table like that must know whose it is before anyone
-- else can call it: erasure, export and per-organisation retention all key on org_id. Nullable, so existing rows and the machine caller
-- are unaffected.
ALTER TABLE vision_analyses ADD COLUMN org_id TEXT;
CREATE INDEX IF NOT EXISTS idx_vision_analyses_org ON vision_analyses(org_id);
