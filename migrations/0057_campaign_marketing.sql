-- Marketing fields for agency campaigns: a goal, the channels used, and simple delivery numbers.
-- All optional, so campaigns made before this migration keep working.
ALTER TABLE campaigns ADD COLUMN goal TEXT;
ALTER TABLE campaigns ADD COLUMN channels TEXT;
ALTER TABLE campaigns ADD COLUMN budget_sen INTEGER;
ALTER TABLE campaigns ADD COLUMN impressions INTEGER;
ALTER TABLE campaigns ADD COLUMN clicks INTEGER;
ALTER TABLE campaigns ADD COLUMN conversions INTEGER;
