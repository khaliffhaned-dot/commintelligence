# Scheduled collection (the `commet-workflow` Worker)

Cloudflare Pages cannot run Cron Triggers, so this small Worker does the scheduling. Every 30 minutes a Cron Trigger starts the
`commet-news-workflow` Workflow. The Workflow asks the app's `/api/cron/pull` to collect and tag coverage, retrying with
back-off, and keeps going until the tagging backlog is cleared (the app tags up to 72 articles per call and waits 60 seconds
between calls).

The app does the real work: news feeds, GNews, social posts, AI tagging with the app's own categories, embeddings. This Worker
only schedules and retries. It needs no database or AI bindings and has no public address.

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
