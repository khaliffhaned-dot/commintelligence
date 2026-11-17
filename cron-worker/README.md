# Scheduled pulls (cron Worker)

Cloudflare Pages cannot run Cron Triggers, so this small Worker calls the app's `/api/cron/pull` every 30 minutes.
That endpoint pulls news and social coverage, tags it, and clears expired sessions and tokens.

## Set up

1. Make a long random secret (at least 24 characters). Keep it out of chat and source control.
2. Add it to the Pages project:
   `npx wrangler pages secret put CRON_SECRET --project-name commet`
3. Add the **same** value to this Worker, then deploy:
   ```
   cd cron-worker
   npx wrangler secret put CRON_SECRET
   npx wrangler deploy
   ```
4. Push or redeploy the Pages project once so it picks up the secret.

If `APP_URL` in `wrangler.jsonc` is not your production address, change it first.

Without `CRON_SECRET` on the Pages project the endpoint answers 404, so it is off by default.
Manual "Pull latest" is limited to organisation owners.
