-- Subscription plans and monthly usage metering.
-- Plans (free | pro | business) and their limits live in functions/_lib/plans.js. Billing provider fields are added when one is chosen.

ALTER TABLE orgs ADD COLUMN plan TEXT NOT NULL DEFAULT 'free';

-- allow-destructive: grandfather every existing organisation onto business (an intentional backfill, not data loss)
-- Everyone who exists today keeps full access: nothing changes for current accounts. Only organisations created after this migration start on 'free'.
UPDATE orgs SET plan = 'business';

-- One row per organisation, metric and calendar month (UTC, 'YYYY-MM'). Incremented atomically against the plan limit.
CREATE TABLE IF NOT EXISTS usage (
  org_id TEXT NOT NULL,
  metric TEXT NOT NULL,
  period TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, metric, period)
);
