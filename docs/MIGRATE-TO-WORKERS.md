# Plan: move the app from Cloudflare Pages to Workers (Static Assets)

Status: plan only. Nothing here has been done, deployed or switched. Reason: Pages cannot keep logs (live tail only) and has no `observability` setting; Workers Logs and traces need a Worker.

## What exists today (the contract to preserve)

- **Static site**: `vite build` writes `dist/` (index.html, assets/, `_headers`, `_redirects`). `_redirects` is the single-page fallback `/*  /index.html  200`. `_headers` carries the security headers and CSP, `no-store` on `/api/*`, `noindex` for the `*.pages.dev` hosts and cache rules.
- **Pages Functions, file-based**: `functions/_middleware.js` (Markdown for Agents on the public pages), `functions/api/**`, `functions/webhooks/{telegram,whatsapp}.js`, `functions/n/[[path]].js`, `functions/r/[token].js`, with shared code in `functions/_lib` and `functions/lib`.
- **Invocation scope** (`public/_routes.json`): the Function runs only for `/api/*`, `/webhooks/*`, `/`, `/privacy(.html)`, `/terms(.html)`, `/n/*`, `/r/*`. Everything else is served as a static file without running code.
- **Config** (`wrangler.jsonc`): `pages_build_output_dir ./dist`, compatibility date 2026-10-01, `limits.cpu_ms 30000`, smart placement, `upload_source_maps`; bindings `AI`, `DB` (D1 commet-intel), `CACHE` (KV), `VECTORIZE`, `REPORTS` (R2), `METRICS` (Analytics Engine), `TASKS` (queue producer), `LIVE_HUB` (Durable Object in the `commet-workflow` Worker, via `script_name`), plus the `vars`. Secrets are set in the Pages dashboard (names only: never copy values).
- **Deploy**: Pages Git integration builds and deploys on every push to `main`. Domain: `peranti.app` (and `commet-148.pages.dev`).
- **Cron Worker** (`commet-workflow`) calls the app at `https://peranti.app` with a shared secret; it does not care whether Pages or a Worker answers, as long as the hostname and secret are unchanged.

## Target

One Worker (suggested name `commet`) with Static Assets:

- `main`: the compiled Pages Functions (`wrangler pages functions build --outdir ./.wrangler/pages-functions --compatibility-date 2026-10-01 --output-routes-path <file>`, outside `assets.directory`), so handlers and middleware are untouched.
- `assets`: `directory ./dist`, `binding ASSETS` (the middleware already calls `env.ASSETS.fetch`), `not_found_handling "single-page-application"` replacing the `_redirects` fallback, `run_worker_first` as an array built from `_routes.json` (`/api`, `/api/*`, `/webhooks/*`, `/`, `/privacy`, `/privacy.html`, `/terms`, `/terms.html`, `/n/*`, `/r/*`; include the bare `/api`, `/webhooks`, `/n`, `/r` paths too).
- Same bindings, vars, limits (`limits.cpu_ms`), placement and compatibility date. `workers_dev false`, `preview_urls false` (as the cron Worker does).
- `observability`: `{ "enabled": true, "head_sampling_rate": 0.25 }` to start (stored data is billed from 1 Dec 2026), `redactQueryString` on, then add `traces` once logs prove useful.
- `.assetsignore`: `_routes.json`, `.wrangler`, `functions` and anything else Pages ignored must not become public.
- Keep `_headers`. Check the static-asset defaults Pages adds (`Access-Control-Allow-Origin`, `Referrer-Policy`, `X-Content-Type-Options`) against a baseline and restore only what is needed.
- Previews: an explicit top-level `previews` block pointing at test resources, not production D1/KV/R2.

## Steps (each ends in a check; nothing is deployed until step 6)

1. **Baseline**: record live Pages responses for: `/`, `/index.html`, a deep link (`/anything`), a missing file, `/api/health`, `/api` and `/api/`, `/privacy` and `/privacy.html`, a Markdown request (`Accept: text/markdown` on `/`), `/webhooks/telegram` (GET), `/n/x`, `/r/x`, `/llms.txt`, `/.well-known/ard.json`, plus status, redirects (308 vs 307) and headers. Save the table to `docs/` so the comparison is repeatable.
2. **Config**: add `wrangler.workers.jsonc` beside the Pages config (kept as the rollback copy) with the target above.
3. **Build**: add scripts `build:worker` (vite build, then the Functions build, outside `dist`) and `dev:worker`/`deploy:worker`; run from clean output; `wrangler deploy --dry-run` confirms entrypoint, assets and bindings.
4. **Local comparison**: `wrangler dev` against the baseline table, including asset hit/miss, the function/asset collisions, `/api` bare and trailing-slash, `Sec-Fetch-Mode: navigate`, and that `_routes.json`, `functions/` and source maps are not served.
5. **Tests**: update the tests that read `wrangler.jsonc`, `_routes.json` and `_redirects`; add checks that the run-worker-first list equals the old include list and the SPA fallback is configured.
6. **Staging deploy** (needs your OK): deploy as a separate Worker name on a `workers.dev` test address with test resources and the secret names set by you; run the baseline table against it, including sign-in, a pull, the live hub and one webhook.
7. **Secrets** (you): set each secret by name on the Worker (`wrangler secret put`), the same values as Pages. I never see or enter values.
8. **Cutover** (you, in the dashboard, needs your OK): connect Workers Builds to the repo (replaces the Pages Git build), move the `peranti.app` custom domain from the Pages project to the Worker, then watch Workers Logs. `commet-148.pages.dev` stops working (it does not move): nothing in the repo uses it except the `noindex` rules in `_headers`.
9. **Cleanup** (later, your call): keep the Pages project paused for a week as the rollback, then delete it and remove the Pages config, `_redirects` and the `pages.dev` rules in `_headers`.

## Risks and how they are handled

- **Redirect status** (Pages 308, Workers 307) on `.html` and trailing-slash URLs: covered in the baseline; use an explicit rule or leave it if no client depends on it.
- **Routes that start running the Worker** (or stop): the route list is translated from `_routes.json` and tested both ways.
- **Different default headers on static files**: compared in step 4.
- **Domain cutover gap**: minutes of downtime if the domain is moved carelessly; do it at a quiet hour, with the rollback below ready.
- **Deploy-on-push changes**: until Workers Builds is connected, pushes still deploy Pages. Do not remove Pages Git deploys before the Worker is serving the domain.
- **Cost**: Workers Logs/traces storage is metered from 1 Dec 2026; start with sampling.
- **The cron Worker's shared secret and `LIVE_HUB` Durable Object are unchanged.**

## Rollback

Before cleanup: move `peranti.app` back to the Pages project (still deployed). The cron Worker, D1, KV, R2 and the Durable Object are shared and untouched, so there is no data to restore.

## What I need from you

Approval to start step 1 to 5 (local, no production change); a go-ahead for each of steps 6 and 8; you set the secrets (step 7) and make the dashboard changes (step 8).
