# Operations runbook

For whoever is on call (today: you). Keep it short and test it. Untested backups are not backups.

## Is it up?

- Public check: `https://peranti.app/api/health` returns 200 when healthy, 503 with `"schema": "behind"` when the database is behind the code, or `"database": "fail"` when D1 is unreachable.
- Human-readable: `https://peranti.app/status.html`.
- Set an uptime monitor on `/api/health` that emails you (Cloudflare Health Checks, or any external monitor). This is a one-time setup you must do.

## First response to an incident

1. Open `/api/health`. Read which check failed.
2. **Schema behind** (`"schema": "behind"`): a deploy skipped a migration. Run `npx wrangler d1 migrations apply commet-intel --remote`. Do not roll back the code first: the database is simply behind.
3. **Database fail**: check Cloudflare status (cloudflarestatus.com) and the D1 dashboard. Nothing to fix on our side if D1 is down.
4. **Bad deploy** (errors began right after a release): Cloudflare dashboard, Workers and Pages, project `commet`, Deployments, pick the last good one, Rollback. Do **not** roll back the database; migrations are written to be backward compatible (see `docs/DEPLOYING.md`).
5. **AI or search errors only**: the app still works. Claim Check shows "verdict could not be produced" and returns the evidence. Check Workers AI and Vectorize status and the AI Gateway.
6. Write down what happened, when, and what fixed it. Tell affected customers if their data or access was affected.

## Backups and restore (D1)

- D1 Time Travel keeps point-in-time history: restore to any minute inside the window. The window is up to 30 days and is shorter on some plans. Confirm yours in the Cloudflare docs.
- Each deploy by the Deploy workflow records a restore point (the `restore-point` artifact on the run).
- See where you are now: `npx wrangler d1 time-travel info commet-intel`
- Restore (this **overwrites the live database** with the past state; everything written since is lost):
  `npx wrangler d1 time-travel restore commet-intel --bookmark=<bookmark>` or `--timestamp=<ISO time>`
- Time Travel does not cover R2 (reports and claim snapshots) or a deleted database. For long-term copies, export regularly:
  `npx wrangler d1 export commet-intel --remote --output backup-$(date +%F).sql` and store it somewhere other than Cloudflare. (Enhancement: schedule this.)
- **Restore drill, once a quarter, on a copy:** export, create a scratch database, import, run `GET /api/health` against it, confirm the row counts. Write down the date. Until the first drill is done, treat restore as unproven.

## Secrets (Cloudflare Pages project settings)

| Secret | What it protects | If lost or changed |
|---|---|---|
| `PASSWORD_PEPPER` | Password hashes | Every peppered password stops working. Never change it without a plan. |
| `MFA_ENCRYPTION_KEY` (32+ chars) | Authenticator secrets at rest | Changing it makes every stored authenticator secret unreadable: all two-step users are locked out of the code step and must use recovery codes, then re-enrol. |
| `ADMIN_PASSCODE` | Legacy shared admin sign-in | Delete it once named platform admins exist. |
| `CRON_SECRET` and the cron worker secret | Scheduled news pulls | See `cron-worker/README.md`. Must match on both sides. |

Generate a key: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`

## People and access

- **Make someone a platform administrator** (they must also turn on two-step sign-in, otherwise it has no effect):
  `npx wrangler d1 execute commet-intel --remote --command "UPDATE users SET platform_admin = 1 WHERE email = 'person@example.com'"`
- **Remove one:** same command with `platform_admin = 0`.
- **A user lost their phone and their recovery codes:** verify who they are by another channel first, then
  `npx wrangler d1 execute commet-intel --remote --command "UPDATE users SET totp_secret_enc = NULL, totp_enabled_at = NULL, totp_last_step = 0 WHERE email = 'person@example.com'"`
  and `DELETE FROM mfa_recovery WHERE user_id = (SELECT id FROM users WHERE email = '...')`. They sign in with the password and set up again. Record why in your notes. For platform administrators, require a second person to approve.
- **Suspected account takeover:** `DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = '...')` ends all their sessions. Then reset their password via the Team page.

## Before changing Claim Check's prompt, model or retrieval

Run `node eval/run.mjs` (see `eval/README.md`) before and after. Do not ship if it reports any dangerous mistake.

## Customer data requests

- Export or delete an organisation: the owner does it on the Team page (Data and privacy). It is audited.
- A person asks you (not their owner) to delete or correct their data: confirm identity, then follow the owner route or do it with an audited manual query. Reply within the time stated in the privacy policy.
