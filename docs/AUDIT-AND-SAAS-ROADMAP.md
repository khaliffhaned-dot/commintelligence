# PRVAiL audit and SaaS roadmap

Audit of the `commintelligence` repository as of this commit. Scope: code, schema, configuration and tests. Not covered: the live
Cloudflare dashboard (secrets, WAF, DNS), penetration testing, legal review.

## What is already solid

- **Multi-tenancy is real and tested.** Organisations, memberships (owner/member), invites, per-org data in `clients`, `contacts`,
  `pitches`, `objectives`, `indicators`, `tag_reviews`, WhatsApp tables. Tests assert one organisation cannot read, edit or delete another's rows.
- **Account security above the usual MVP bar.** PBKDF2 with a secret pepper, hashed session tokens, sliding and absolute session limits,
  device list, email verification, password reset, login/sign-up rate limits, Turnstile, an audit log with retention, CSRF header on every write.
- **Sensible edge hardening.** CSP, HSTS, `X-Frame-Options: DENY`, `no-store` on `/api/*`.
- **Real test suite** (120 tests) that runs the real middleware against an in-memory database and emulates D1 limits.
- **Trials** exist (admin-issued links, time-limited orgs).
- **Local deploy safety net.** `npm run verify` (migrations + typecheck + tests), pre-push hook (`.githooks/pre-push`), and an optional Cloudflare Pages build command that runs the same checks before deploy. No GitHub Actions CI.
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
| H3 | Deploys on push to `main` with no migration step. | Code that reads a new column ships before the migration is applied, and every sign-in fails. | **Mitigated locally.** Pre-push hook + `npm run verify` + optional Pages build command. Migrations still must be applied manually before push. No CI. |
| H4 | Data sourcing and licensing. Headlines are collected from outlet RSS feeds, YouTube and Reddit and stored, embedded and shown to customers. | Commercial resale of third-party content has terms and licensing implications that a free tool does not. | Open: needs legal review before charging. |
| H5 | No customer data export or account/organisation deletion. | Malaysia's PDPA gives people access and correction rights, and enterprise buyers will ask for exit and deletion. | **Done.** `GET /api/org-data` and `DELETE /api/org-data` (owner-only, password confirmation, audited, cascading). |

### Medium

| # | Finding | Notes |
|---|---|---|
| M1 | Site admin is one shared passcode and a hard-coded `admin@prvail.local` account. No MFA for admins or users. | Rate-limited and audited, but it is a single secret that grants all-tenant control (`trials`, admin tools). MFA tables exist (0019). |
| M2 | `items` and `social_posts` are shared across tenants. | Fine for public news. Confirm no tenant-specific tagging or client data is ever written to them. |
| M3 | CSP allows scripts from unpkg, cdnjs and jsdelivr and `style-src 'unsafe-inline'`; no Subresource Integrity. | Supply-chain exposure. Self-host libraries. |
| M4 | The rate limiter (`allowAttempt`) does a D1 read and write per request. | Adds D1 load on every limited call. Move hot limits to a Durable Object or KV counter at scale. |
| M5 | Roles are only owner/member. Member cap is a constant (`MAX_MEMBERS = 20`), not per plan. | Needs viewer/admin roles and per-plan seats for team sales. (roleLabel already accepts 'viewer'.) |
| M6 | `index.tsx` is a single large file with all views, and no UI tests. | Slows every change and hides regressions. Split by view. |
| M7 | Claim Check verdict quality is unmeasured. | Headline-only evidence, an LLM judge, no evaluation set. Build a labelled set of local rumours and track accuracy before selling it. |

### Low

- Naming is inconsistent (`commet`, `commet-intel`, package name `prvail-|-communications-intelligence`, domain `peranti.app`, brand PRVAiL).
- The local `vite build` fails when the repo sits inside OneDrive (file-read error). Keep the repo outside synced folders.
- No status page or uptime alerting. Analytics Engine metrics exist but nothing watches them.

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
1. ~~CI~~ Local safety net is in place (verify + pre-push + optional Pages build). Keep migrations applied before push.
2. Pick a billing provider and add: checkout, webhook, `orgs.plan` updates, grace period on failed payment, cancel/downgrade, invoices.
3. ~~Wire the plan and usage screen~~ Done (`renderPlanCard` in Team view).
4. ~~Data export and organisation deletion~~ Done (`/api/org-data`).
5. Legal: terms, privacy policy aligned to PDPA, and a review of content-source licensing (H4).
6. ~~Feed manageability~~ Done (D1 table + `/api/feeds` + health tracking).

**Phase 2: sellable to teams (4 to 8 weeks)**
1. Viewer and admin roles; seats per plan.
2. MFA (TOTP) for owners; replace the shared admin passcode with named platform admins.
3. Self-hosted front-end libraries and a tightened CSP.
4. Split `index.tsx` by view; add UI smoke tests.
5. Claim Check evaluation set and a published accuracy figure.
6. Simple UI for feed management (currently API-only).
7. Deeper fusion metrics that explicitly combine news + WhatsApp volume for client share-of-voice.

**Phase 3: enterprise and scale**
1. SSO (SAML/OIDC), audit-log export, data-residency statement.
2. Public API with per-org keys and the same quota system.
3. Move hot counters off D1; alerting and a status page.

## Open decision: billing provider

Options to compare for a Malaysian business: Stripe Billing (cards, subscriptions, tax and invoicing tooling; confirm availability for your
entity and whether FPX is offered), or a local gateway such as Billplz or SenangPay (FPX bank transfer, local invoicing; recurring billing is
weaker). Local buyers such as agencies and GLCs often pay by invoice, so a manual "invoice" plan switch by the admin may be enough for the first customers.
