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
