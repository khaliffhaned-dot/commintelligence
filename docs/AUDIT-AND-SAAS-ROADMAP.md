# PRVAiL audit and SaaS roadmap

Audit of the `commintelligence` repository as of this commit. Scope: code, schema, configuration and tests. Not covered: the live
Cloudflare dashboard (secrets, WAF, DNS), penetration testing, legal review.

> **Re-verified 2026-12-06.** Stale figures below are corrected in place; new measurements are in "Measured 2026-12-06". The findings
> and their severities are unchanged except where a status column says otherwise. The test suite has grown from 120 to 1,026 since this
> audit was first written, so "120 tests" should not be quoted any more.

## What is already solid

- **Multi-tenancy is real and tested.** Organisations, memberships (owner/member), invites, per-org data in `clients`, `contacts`,
  `pitches`, `objectives`, `indicators`, `tag_reviews`, WhatsApp tables. Tests assert one organisation cannot read, edit or delete another's rows.
- **Account security above the usual MVP bar.** PBKDF2 with a secret pepper, hashed session tokens, sliding and absolute session limits,
  device list, email verification, password reset, login/sign-up rate limits, Turnstile, an audit log with retention, CSRF header on every write.
- **Sensible edge hardening.** CSP, HSTS, `X-Frame-Options: DENY`, `no-store` on `/api/*`.
- **Real test suite** (1,026 tests as of 2026-12-06) that runs the real middleware against an in-memory database and emulates D1 limits.
- **Trials** exist (admin-issued links, time-limited orgs).
- **Local deploy safety net.** `npm run verify` (migrations + typecheck + lint + tests), a pre-push hook (`.githooks/pre-push`, enabled in the working clone on 2026-12-06), and a Cloudflare Pages build command that can run the same checks before deploy. No GitHub Actions CI. The Pages build command is still unset, and it is the only gate that does not depend on a local clone.
- **Lint gate.** `eslint . --max-warnings 0` is chained into `verify` as of 2026-12-06, and the 41 accumulated `no-unused-vars` warnings were cleared, so a single new unused variable now fails the gate.
- **Plan & usage UI.** `renderPlanCard` is mounted in the Team view and calls `GET /api/plan`.
- **Data rights.** Owner-only `GET /api/org-data` (export) and `DELETE /api/org-data` (organisation deletion with password confirmation, rate limits, cascading cleanup of orphans and R2, system-level audit). Implemented in `functions/api/org-data.js` + `functions/_lib/orgdata.js`.
- **Configurable news sources.** Feeds moved from hardcoded array to D1 `feeds` table (migration 0022). Owner API at `/api/feeds` to list/add/toggle/delete. Puller writes health (last_ok, last_items, last_error) on every run. This is the manageability layer for Malaysian multilingual coverage.

## Findings

Severity is about risk to a paying customer base, not to today's handful of users.

### High

| # | Finding | Why it matters | Status |
|---|---|---|---|
| H1 | No plans, quotas or billing. Cost-bearing features (AI, embeddings, image checks) were limited only by hourly burst caps. | One customer could consume the shared AI allowance for the month; nothing can be sold. | **Foundation built** (plans, monthly metering, enforcement, `/api/plan`, plan card in Team view). Billing provider still to choose. |
| H2 | `POST /api/claim` and `GET /api/semantic` had no per-organisation rate limit. | Unbounded AI and embedding spend by any signed-in user. | **Fixed**. |
| H3 | Deploys on push to `main` with no migration step. | Code that reads a new column ships before the migration is applied, and every sign-in fails. | **Mitigated locally, not remotely.** Pre-push hook enabled 2026-12-06 + `npm run verify`. The Pages build command is still unset, and it is the only gate independent of a local clone. Migrations must still be applied manually before push. No CI. No longer hypothetical: an unparseable `wrangler.jsonc` reached `main` on 2026-12-06 — see "Measured 2026-12-06". |
| H4 | Data sourcing and licensing. Headlines are collected from outlet RSS feeds, YouTube and Reddit and stored, embedded and shown to customers. | Commercial resale of third-party content has terms and licensing implications that a free tool does not. | Open: needs legal review before charging. |
| H5 | No customer data export or account/organisation deletion. | Malaysia's PDPA gives people access and correction rights, and enterprise buyers will ask for exit and deletion. | **Done.** `GET /api/org-data` and `DELETE /api/org-data` (owner-only, password confirmation, audited, cascading). |

### Medium

| # | Finding | Notes |
|---|---|---|
| M1 | Site admin is one shared passcode and a hard-coded `admin@prvail.local` account. No MFA for admins or users. | Rate-limited and audited, but it is a single secret that grants all-tenant control (`trials`, admin tools). MFA tables exist (0019). |
| M2 | `items` and `social_posts` are shared across tenants. | Fine for public news. Confirm no tenant-specific tagging or client data is ever written to them. |
| M3 | CSP allows scripts from unpkg, cdnjs and jsdelivr and `style-src 'unsafe-inline'`; no Subresource Integrity. | Supply-chain exposure. Self-host libraries. |
| M4 | The rate limiter (`allowAttempt`) does a D1 read and write per request. | Adds D1 load on every limited call. Move hot limits to a Durable Object or KV counter at scale. |
| M5 | ~~Roles are only owner/member.~~ Viewer is implemented and enforced centrally in the API middleware (observed 2026-12-06); owners invite viewers from Team. Member cap is still a constant (`MAX_MEMBERS = 20`), not per plan. | Remaining gap: per-plan seats and an admin role between owner and member, for team sales. |
| M6 | `index.tsx` is a single large file with all views (8,395 lines as of 2026-12-06), and no UI tests. | Slows every change and hides regressions. It is also why the eager JS bundle is 1,061 kB: every view ships on first load. Split by view. |
| M7 | Claim Check verdict quality is unmeasured. | Headline-only evidence, an LLM judge, no evaluation set. Build a labelled set of local rumours and track accuracy before selling it. |

### Low

- Naming is inconsistent (`commet`, `commet-intel`, package name `prvail-|-communications-intelligence`, brand PRVAiL). The move to `prvail.my` left `peranti.app` references behind; the service URLs in `ARCHITECTURE.md`, `docs/RUNBOOK.md` and `docs/GOOGLE-SIGNIN.md` were corrected to `prvail.my` on 2026-12-07. The contact address `hello@peranti.app` was left deliberately (it still routes); `prvail.my` now has its own routing, so moving the contact is a copy decision, not a fix.
- The local `vite build` fails when the repo sits inside OneDrive (file-read error). Keep the repo outside synced folders.
- No status page or uptime alerting. Analytics Engine metrics exist but nothing watches them.

## Measured 2026-12-06

Verified on a fresh clone at `C:\Users\Mkhal\commintelligence` (outside OneDrive), Node v24.22.1, npm 12.2.3.

### Gate status

- `npm run verify` = `check:migrations` (51 migrations) + `tsc --noEmit` + `eslint . --max-warnings 0` + `node --test tests/*.test.js`.
  All green: 1,026 tests, 1,018 pass, 0 fail, 8 skipped.
- Lint was added and chained into `verify` on 2026-12-06. All 41 accumulated `no-unused-vars` warnings were cleared first, so the gate
  is now `--max-warnings 0` and one new unused variable fails it.
- `.githooks/pre-push` runs `verify`. It was **not** enabled in the working clone until 2026-12-06, and `core.hooksPath` lives in
  `.git/config`, so **every fresh clone starts with the hook off**. Enabling it is a per-clone step, not a repository property.
- The Cloudflare Pages build command is still the default. Setting it to
  `npm run check:migrations && npm run typecheck && npm run lint && npm test && npm run build` is the only gate that does not depend on a
  local clone. **Not done: it needs the Cloudflare dashboard.** See `docs/DEPLOYING.md`.
- `main` has no branch protection, and there is no CI (B3, GitHub Actions billing-locked).

### The incident that motivates the above

At `f0b9918` — `main`'s HEAD on 2026-12-06 — `wrangler.jsonc` was not parseable. The comma after `d1_databases` had been deleted, and two
stray top-level objects (a verbatim copy of `cron-worker/wrangler.jsonc`'s `observability` and `vars` blocks) had been appended after the
closing brace. `tests/queue.test.js` parses that file, so `npm run verify` would have blocked the push. Nothing ran. Repaired in `5ab63a4`;
the file is now byte-identical to `f0b9918`'s parent.

### Production build

`npm run build` succeeds in 19.3s now that the clone is outside OneDrive, which resolves the build half of B5.

| Asset | Size | gzip | Loading |
|---|---|---|---|
| `index-*.js` | 1,061.70 kB | 343.22 kB | **eager** — all ~30 views in one chunk |
| `index-*.css` | 540.91 kB | 88.67 kB | **eager** |
| `index.html` | 46.49 kB | 11.58 kB | eager |
| `index-*.js` (second) | 43.02 kB | 13.48 kB | deferred chunk |
| `maplibre-gl-*.js` | 1,126.07 kB | 310.82 kB | lazy — `await import()` in `city-map.ts:77` |
| `maplibre-gl-worker` | 556.63 kB | — | lazy |
| `maplibre-gl-*.css` | 71.53 kB | 10.18 kB | lazy |
| `c2pa_bg-*.wasm` | 9,169.97 kB | 3,500.33 kB | lazy — `await import()` in `c2pa-verify.ts:23` |

First paint is **≈432 kB gzipped** of JS and CSS. The two heaviest assets in the build — the 9.2 MB C2PA WebAssembly and MapLibre — are
already correctly deferred with dynamic `import()` and no `modulepreload`, so they do not touch first load. That is worth stating plainly in
diligence, because the raw build output makes them look catastrophic.

The remaining win is M6: splitting `index.tsx` by view would take most of the 343 kB eager JS off first load, since a signed-out visitor or a
user on one screen never needs the other ~29. Vite also warns that chunks exceed 500 kB.

### Code size

`index.tsx` is 8,395 lines (from 8,584 after the 2026-12-06 dead-code removal). `index.css` is 6,714 lines and unlayered, so it overrides
Tailwind's layered utilities and forces `!` suffixes in the React components (`border-t-2!`, `m-0!`, `text-[15px]!`). One view
(`src/dashboard/BriefingDashboard.tsx`) has been ported to React; `docs/GROK-INSTRUCTIONS.md` describes porting the rest one at a time.

## What changed in this commit

- Migration `0022_feeds.sql`: `feeds` table + seed of verified English/Malay/selected Chinese/Tamil/specialist sources.
- `functions/api/pull.js`: loads active feeds from D1, writes health back to the table.
- `functions/_lib/intel.js`: removed hardcoded `FEEDS`.
- New `functions/api/feeds.js`: owner-only list / add / toggle / delete.
- README repositioned around signal fusion (public news + client WhatsApp dark social) and configurable sources.
- This closes the "hardcoded feeds / no manageability" critique and moves the platform further from news aggregator toward operable communications intelligence.

Plan limits in `plans.js` are placeholders to tune; they are not prices.

## Deploy order matters

`getAuth` now reads `orgs.plan`. **Apply migration 0017 to the production D1 database before the new code deploys**, otherwise every
sign-in fails with "no such column". Then deploy.

**Apply migration 0022 before deploying the code that reads the `feeds` table.**

```
npx wrangler d1 migrations apply commet-intel --remote
```

## Roadmap

**Phase 1: safe to charge (2 to 4 weeks)**
1. ~~CI~~ Local safety net is in place (`verify` + pre-push, the latter enabled 2026-12-06). **Still to do: set the Cloudflare Pages build command** to `npm run check:migrations && npm run typecheck && npm run lint && npm test && npm run build`. It is the only gate that does not depend on a local clone, and it is what would have stopped the 2026-12-06 `wrangler.jsonc` incident. Keep migrations applied before push.
2. Pick a billing provider and add: checkout, webhook, `orgs.plan` updates, grace period on failed payment, cancel/downgrade, invoices.
3. ~~Wire the plan and usage screen~~ Done (`renderPlanCard` in Team view).
4. ~~Data export and organisation deletion~~ Done (`/api/org-data`).
5. Legal: terms, privacy policy aligned to PDPA, and a review of content-source licensing (H4).
6. ~~Feed manageability~~ Done (D1 table + `/api/feeds` + health tracking).

**Phase 2: sellable to teams (4 to 8 weeks)**
1. Admin role and seats per plan (the viewer role already shipped).
2. MFA (TOTP) for owners; replace the shared admin passcode with named platform admins.
3. Self-hosted front-end libraries and a tightened CSP.
4. Split `index.tsx` by view; add UI smoke tests.
5. Claim Check evaluation set and a published accuracy figure.
6. Simple UI for feed management (currently API-only).
7. Deeper fusion metrics that explicitly combine news + WhatsApp volume for client share-of-voice.

**Phase 3: enterprise and scale**
1. SSO (SAML/OIDC), audit-log export, data-residency statement.
2. ~~Public API with per-org keys~~ exists (`functions/api/keys.js`: SHA-256-hashed `prv_` keys, middleware auth, a readable-route allowlist and per-key limits). Remaining: public documentation and tying keys to the same plan quota system.
3. Move hot counters off D1; alerting and a status page.

## Open decision: billing provider

Options to compare for a Malaysian business: Stripe Billing (cards, subscriptions, tax and invoicing tooling; confirm availability for your
entity and whether FPX is offered), or a local gateway such as Billplz or SenangPay (FPX bank transfer, local invoicing; recurring billing is
weaker). Local buyers such as agencies and GLCs often pay by invoice, so a manual "invoice" plan switch by the admin may be enough for the first customers.
