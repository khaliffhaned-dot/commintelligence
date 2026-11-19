-- Jobs the queue consumer gave up on after its last attempt (see cron-worker/src/queue.js). Kept so a failure is visible and can be retried
-- by hand, instead of vanishing from the queue. Pruned after 30 days by the retention job.
CREATE TABLE IF NOT EXISTS failed_jobs (
  id TEXT PRIMARY KEY,
  queue TEXT NOT NULL,
  payload TEXT NOT NULL,        -- the job as it was queued (JSON)
  error TEXT NOT NULL,
  attempts INTEGER DEFAULT 3,
  failed_at TEXT NOT NULL       -- ISO 8601
);
CREATE INDEX IF NOT EXISTS idx_failed_jobs_failed_at ON failed_jobs(failed_at);
