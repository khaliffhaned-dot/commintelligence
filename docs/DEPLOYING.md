# Deploying PRVAiL safely

## The rule

**Database first, code second.** New code may read new columns. If it ships before its migration, every query that touches the column
fails (for example every sign-in, when `getAuth` started reading `orgs.plan`). So:

1. Merge to `main` only when CI is green (`.github/workflows/ci.yml`: migration check, typecheck, tests, build, dependency audit).
2. Apply migrations to production D1.
3. Deploy the app.
4. Check `GET /api/health`. It returns 503 with `"schema": "behind"` if the database is behind the code.

`.github/workflows/deploy.yml` does steps 2 to 4 in that order and records a D1 restore point first.

## Writing migrations (expand, then contract)

Old code keeps running for a short time after the migration is applied, so a migration must not break it.

- Add tables and columns in one release. Stop using something in a later release. Remove it in a third. Never rename or drop in the same release as the code change.
- `ADD COLUMN ... NOT NULL` needs a `DEFAULT`.
- Anything destructive (`DROP`, a blanket `UPDATE` or `DELETE`) needs a line `-- allow-destructive: <reason>` and a reviewer who reads it. `npm run check:migrations` enforces this.
- Test locally: `npm run check:migrations && npm test`.

## One-time setup (needs you)

These need credentials only you hold. Until they are done, deploys stay automatic through Cloudflare Pages Git integration and **do not** wait for CI.

1. In GitHub: Settings, Secrets and variables, Actions: add `CLOUDFLARE_API_TOKEN` (permissions: Pages Edit, D1 Edit, Account Settings Read) and `CLOUDFLARE_ACCOUNT_ID`.
2. In GitHub: Settings, Environments: create `production` and add yourself as a required reviewer.
3. In GitHub: Settings, Branches: protect `main`: require pull requests and the `test` check to pass.
4. In Cloudflare Pages: disconnect automatic Git deployments for production so that only the Deploy workflow ships it. Confirm the project name is `commet`.
5. Add an uptime monitor (Cloudflare Health Checks or any external service) on `https://peranti.app/api/health`, alerting your email.

## Rolling back

- **Code:** Cloudflare Pages, Deployments, choose the previous deployment, Rollback.
- **Data:** each deploy records a D1 Time Travel bookmark (`restore-point` artifact). Restore with
  `npx wrangler d1 time-travel restore commet-intel --bookmark=<bookmark>`. See `docs/RUNBOOK.md`.
