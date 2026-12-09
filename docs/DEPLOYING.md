# Deploying PRVAiL safely (no paid CI needed)

## The rule

**Database first, code second.** New code may read new columns. If it ships before its migration, every query that touches the column
fails (for example every sign-in, when `getAuth` started reading `orgs.plan`). Cloudflare Pages deploys on every push to `main`, so:

1. **Check locally before you push:** `npm run verify` (migration check, typecheck, lint, all tests). A git pre-push hook runs it for you (see below).
2. **Apply new migrations to production first** (see "Applying migrations").
3. **Push.** Cloudflare Pages builds and deploys.
4. **Check `GET /api/health`** (or `/status`). It returns 503 with `"schema": "behind"` if the database is behind the code.

## Local safety net

- `npm run verify` runs `check:migrations`, `typecheck`, `lint` and `test`. Lint is `eslint . --max-warnings 0`, so one new unused
  variable fails it.
- A pre-push hook in `.githooks/pre-push` runs it automatically and blocks the push if anything fails. Turn it on once per clone:
  `git config core.hooksPath .githooks`
  Skip it for one push only if you must: `git push --no-verify`.
  The setting lives in `.git/config`, so **every fresh clone starts with the hook off**. It is not inherited from the repository.
- **Also set the gate up in Cloudflare: it is the only one that does not depend on a local clone.** Free, and it runs on Cloudflare
  rather than GitHub (Actions is billing-locked — see B3 in `docs/BLOCKERS-AND-ENHANCEMENTS.md`). In the Pages project, Settings,
  Builds, set the build command to:

  `npm run check:migrations && npm run typecheck && npm run lint && npm test && npm run build`

  A failing check then stops the deployment instead of shipping it.

Why both are worth having: on 2026-12-06 an unparseable `wrangler.jsonc` — a missing comma after `d1_databases`, plus two stray
top-level objects pasted from the cron Worker's config — was committed and pushed straight to `main`, where Pages deploys on push.
`tests/queue.test.js` parses that file, so `npm run verify` would have blocked it, but the hook was not enabled in the clone and
there is no CI, so nothing ran. Repaired in `5ab63a4`.

## Applying migrations

Preferred, from a clone that is not inside OneDrive:
`npx wrangler d1 migrations apply commet-intel --remote`

If wrangler cannot run (it fails when the repo is inside OneDrive), a migration can be applied statement by statement through any D1 SQL console or the
Cloudflare MCP connector, **and** recorded so wrangler does not repeat it later:
`INSERT INTO d1_migrations (name) VALUES ('00NN_name.sql')`. Migrations 0017 to 0019 were applied this way.

Before a risky migration, note a restore point: `npx wrangler d1 time-travel info commet-intel`.

## Writing migrations (expand, then contract)

Old code keeps running for a short time after the migration is applied, so a migration must not break it.

- Add tables and columns in one release. Stop using something in a later release. Remove it in a third. Never rename or drop in the same release as the code change.
- `ADD COLUMN ... NOT NULL` needs a `DEFAULT`.
- Anything destructive (`DROP`, a blanket `UPDATE` or `DELETE`) needs a line `-- allow-destructive: <reason>` and a reviewer who reads it. `npm run check:migrations` enforces this.

## Rolling back

- **Code:** Cloudflare Pages, Deployments, choose the previous deployment, Rollback.
- **Data:** D1 Time Travel. See `docs/RUNBOOK.md`.
