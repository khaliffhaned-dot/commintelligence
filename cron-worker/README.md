# Scheduled collection (the `commet-workflow` Worker)

Cloudflare Pages cannot run Cron Triggers, so this small Worker does the scheduling. Every 30 minutes a Cron Trigger starts the
`commet-news-workflow` Workflow. The Workflow asks the app's `/api/cron/pull` to collect and tag coverage, retrying with
back-off, and keeps going until the tagging backlog is cleared (the app tags up to 72 articles per call and waits 60 seconds
between calls).

By default the app does the real work: news feeds, GNews, social posts, AI tagging with the app's own categories, embeddings.
This Worker only schedules and retries, and has no public address. It also has database, AI, search and metrics bindings,
because it is the consumer of the optional queue pipeline (below); the default path does not use them.

> This replaces an earlier version of `commet-workflow` that fetched GNews itself and tagged articles with its own, older
> categories (including political parties). That version never completed a run (`GNEWS_API_KEY not set`) and its public
> `/create` endpoint let anyone start runs. Deploying this version removes both.

## Set up

1. Make a long random secret (at least 24 characters) and keep it out of chat and source control.
2. Put the **same** value in both places:
   ```
   npx wrangler pages secret put CRON_SECRET --project-name commet
   cd cron-worker
   npx wrangler secret put CRON_SECRET
   ```
3. Push or redeploy the Pages project so it picks up the secret, then deploy this Worker:
   ```
   npx wrangler deploy
   ```
4. Try it without waiting for the schedule, and watch the result:
   ```
   npx wrangler workflows trigger commet-news-workflow
   npx wrangler workflows instances list commet-news-workflow
   ```

If `APP_URL` in `wrangler.jsonc` is not your production address, change it first.

## If a run fails

`npx wrangler workflows instances describe commet-news-workflow <instance id>` shows the error.
- *HTTP 404 / 401 / 403*: the secret is missing or different on one side, or Pages has not been redeployed since it was set.
- *HTTP 5xx or "Could not reach the app"*: retried automatically three times, then the run is marked errored; the next
  scheduled run starts fresh.

Without `CRON_SECRET` on the Pages project the endpoint answers 404, so scheduled pulls are off by default. Manual
"Pull latest" is limited to organisation owners.

## The queue pipeline (optional, off by default)

Instead of one request that reads every feed, tags and embeds, the app can queue **one job per feed** on the `commet-tasks`
queue. This Worker consumes them. Each job has its own retries, so one dead feed no longer slows or fails the whole run.

- A job that fails is retried after **30 seconds**, then **60 seconds**. On the third failure it is written to the D1 table
  `failed_jobs` (with the job as queued and the error) and acknowledged, so nothing retries forever and nothing is lost.
- If the queue cannot be written to, the app runs the normal direct pull for that run, so collection never stops because
  of the queue.

Nothing changes until you do all of these, in this order:

1. Create the queue (once): `npx wrangler queues create commet-tasks`
2. Deploy this Worker so it starts consuming: `cd cron-worker && npx wrangler deploy`
3. Optional: `npx wrangler secret put GNEWS_API_KEY` here too, if you use GNews (GNews jobs are skipped without it).
4. Make sure the Pages project has the queue bound as `TASKS` (Pages project, Settings, Bindings) and redeploy it.
5. Set `QUEUE_PIPELINE` to `1` on the Pages project and redeploy. Set it back to `0` (or remove it) to return to the direct pull.

To see failures: `SELECT * FROM failed_jobs ORDER BY failed_at DESC;` in the D1 console. Entries older than 30 days are removed
by the retention job. Per-job metrics are in Analytics Engine as the `queue.job` event.

## Daily backup and clean-up

A second Cron Trigger runs once a day at **19:00 UTC (03:00 in Malaysia)** and asks the app to run `POST /api/cron/backup`. It:

1. Writes a snapshot of the critical tables (news, organisations, memberships, people, audit log, vision analyses) to R2 as
   `backups/YYYY-MM-DD/<table>.json.gz`, plus a `manifest.json` with row counts and checksums. The manifest is written **last**, so a
   backup that died part way has no manifest and is simply redone.
2. Only if that worked: deletes backups older than 30 days. If backups are failing, the last good ones are kept.
3. Removes data past its retention period, **after** the backup so it is already in it: failed jobs after 30 days, vision analyses
   after 180, audit entries after 400 (the existing policy).

**What a backup is not.** It contains **no passwords, salts or two-step secrets** (people are exported without them). It is a readable,
portable copy for audit and recovery planning, not a full-fidelity restore. For that, use D1 **Time Travel** (point-in-time recovery).
If accounts are ever restored from a backup, people must reset their passwords.

**Run it by hand** (for example to test it): `curl -X POST -H "X-Cron-Secret: <the secret>" -H "X-Requested-With: fetch" https://peranti.app/api/cron/backup?force=1`

**A decision for you: how long to keep news articles.** By default articles are kept forever. The news archive is shared by every
organisation, and Client Coverage's "all time" view and the 3-year history load depend on it. To delete older articles (with their search
vectors and review overrides), set `RETENTION_ITEMS_DAYS` on the Pages project (minimum 30, for example `365`). Do not set it to 90 unless
you accept that nobody can look further back than that.

**Erasing an organisation (right to erasure).** A platform administrator can `POST /api/admin/erase-tenant` with `{ "orgId": "...", "confirm": "<exact organisation name>" }`.
It removes the organisation's data, its people who belong nowhere else, and its files, and leaves one record (counts only) in the audit log.
Copies in backups disappear when those backups expire (30 days). If a backup is ever restored, erase again using the `org.erased` records.

Make sure the Pages project has the R2 bucket bound as `REPORTS` (it already is) and redeploy the Worker (`npx wrangler deploy`) so it picks up the new trigger.
