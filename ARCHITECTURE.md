# PRVAiL / commet — System architecture

Malaysian media-monitoring and PR-measurement SaaS, served at https://peranti.app. This document describes how the system is put together, what each of the nine enterprise upgrades does, where it deviates from the original brief and why, and what an operator has to do. Route documentation is generated into `docs/API.md`; change history is in `CHANGELOG.md`.

## 1. Platform at a glance

| Part | Technology | Notes |
|---|---|---|
| App + API | Cloudflare Pages (project `commet`), Pages Functions under `functions/api/**` | File-based routes; `_middleware.js` does auth, CSRF, rate limits, versioning, request ids, generic audit |
| Database | D1 `commet-intel` | Migrations in `migrations/` (expand-then-contract; checked by `npm run check:migrations`) |
| Cache / limits / breakers | KV `CACHE` | Rate limiting, circuit-breaker state, health cache |
| Files | R2 `REPORTS` | Report snapshots `{orgId}/…`, client logos, claim snapshots, system backups `backups/…` |
| Search | Vectorize `commet-news` | Embeddings (1024-dim); changing the embedding model needs a re-index |
| AI | Workers AI via AI Gateway, multi-model router | Section 3.1 |
| Metrics | Analytics Engine `METRICS` via `track()` | Every AI call, queue job, circuit transition, webhook delivery |
| Scheduling | Worker `commet-workflow` (`cron-worker/`) | Two crons: news every 30 min, backup daily 19:00 UTC |
| Queue | `commet-tasks` | Producer in Pages (`TASKS`), consumer in the cron Worker |

### Multi-tenancy
Every customer organisation has an `org_id`. Tenant tables carry it and every query on them is scoped by it. Shared-by-design tables are `items`, `social_posts` and `feeds` (public news, operated by the platform). Roles: `owner`, `member`, `viewer`. Platform administrators (`users.platform_admin`, which requires MFA, or the legacy admin-passcode account) are a separate level checked by `requireSiteAdmin`.

### Authentication surfaces
- Signed-in users: session cookie, checked in `_middleware.js` (`data.auth`).
- `/api/cron/*`: header `X-Cron-Secret` (`CRON_SECRET`); unauthorised callers get 404.
- `/api/vision/*`: `Authorization: Bearer <CRON_SECRET>`.
- `/api/health`: public summary; `?deep=1` needs the cron secret.

## 2. Request lifecycle
1. `/api/v1/*` is normalised to `/api/*` (item 7).
2. Request id, CSRF (`X-Requested-With`), rate limits, authentication, role gates.
3. The route handler runs; handlers that wrote a specific audit entry set `data._audited = true`.
4. A generic audit entry is added for mutating requests that had none; `X-API-Version: 1` and the request id are on every response, including errors.

## 3. The nine upgrades

### 3.1 Multi-model AI router (`_lib/ai-router.js`, `ai-prices.js`, `airun.js`)
Routes each task type to a model (`MODEL_MAP`) with ordered fallbacks and presets, a per-call timeout (timer cleared on completion) and `AIRouteError`. `runAIDetailed` returns model, latency and token usage. **Every AI call is logged to Analytics Engine** (`ai.call`: task, model, outcome, latency, tokens, estimated cost). Classification (`classify.js`) goes through the router.

### 3.2 Queue-based news pipeline (`_lib/ingest.js`, `pullqueue.js`, `cron-worker/src/queue.js`)
Collection is split into steps shared by the direct pull and the queue consumer (`fetchFeed`, `storeFresh`, `tagItems`). With `QUEUE_PIPELINE=1` and the `TASKS` queue bound, `/api/cron/pull` enqueues one job per feed (plus gnews / tag / embed jobs). The consumer retries with back-off (30 s, 60 s, … max 15 min); after 3 attempts the job is written to **`failed_jobs`** and acknowledged. Permanent errors (unknown or malformed job) skip retries. If the queue cannot be written to, the cron falls back to the direct pull, so collection never stops because of the queue.

### 3.3 Structured audit logging (`_lib/audit.js`, `audit_log`)
Who / what / when / where: org, user, actor, action, target, short detail, masked IP, user agent (control characters stripped). Writing an entry never fails the request. Covers sign-in/out, MFA, team, clients, exports, risk exports, vision analysis, webhooks, backups and erasure. Retention 400 days. `tests/audit-coverage.test.js` fails if a mutating route has no audit.

### 3.4 Health endpoint (`/api/health`, `public/status.js`)
Probes database, search index, object storage and cache (and, with `?deep=1`, further checks); returns `healthy | degraded | unhealthy`. Only probes are cached, never configuration.

### 3.5 Circuit breaker (`_lib/circuit-breaker.js`)
CLOSED → OPEN after 5 failures → HALF_OPEN after 60 s with up to 3 trial calls. State lives in KV (with per-isolate serialisation and an in-memory fallback). 4xx answers do not count (the service answered); 408, 429, 5xx and network errors do. Used for GNews and, per webhook, `webhook:<id>`. Transitions are logged to metrics.

### 3.6 Backup, retention, erasure (`backup.js`, `retention.js`, `api/cron/backup.js`, `api/admin/erase-tenant.js`)
Daily gzip JSON backups to R2 (`backups/<date>/`), manifest written last; credentials are never exported (column allow-list for `users`). Backups older than 30 days are pruned only after a successful backup. Retention then removes data past its period: failed jobs 30 d, vision analyses 180 d, webhook deliveries 30 d (never while still retrying), audit 400 d, and — only if `RETENTION_ITEMS_DAYS` is set (minimum 30) — old news with its vectors and reviews. **Erase-tenant** (platform admin, exact-name confirmation, daily limit, never your own org) deletes every table in `ORG_TABLES`, orphaned users and the org's R2 prefix, leaving a count-only proof record. Full disaster recovery uses **D1 Time Travel**; the R2 backups are for export and partial restore.

### 3.7 API versioning (`api/v1/[[path]].js`, generated `_registry.js`)
`/api/v1/*` aliases the current API; `X-API-Version: 1` on every response. `npm run build:registry` regenerates the registry after adding or removing a route (the tests fail if it is stale).

### 3.8 Multi-tenant isolation (`_lib/tenant.js`, `tests/tenant-isolation.test.js`, `tests/tenant-sweep.test.js`)
- `getTenantId`, `tenantKey`, `isTenantKey` derive the tenant from the session and keep R2 keys inside `{orgId}/…` (rejecting `..`, encoded separators, backslashes).
- A static guard fails if any SQL statement on a tenant table lacks an `org_id` condition unless it is on a reviewed list with a stated reason; inserts must set `org_id`.
- A dynamic sweep seeds two organisations and, as the second, calls every GET route with the first's ids, attempts writes, deletes and attachments by id, probes storage keys, and records every executed statement's bound values.
- Findings fixed: the **feeds API was global configuration editable by any organisation** and is now platform-admin only; `vision_analyses` gained a nullable `org_id` (migration 0027; NULL means the platform's own machine caller).
- Disclosure: an earlier scan reporting "zero gaps" was invalid (a shell-escaping bug); it was redone as a proper test and the real list (37 entries) was reviewed.

### 3.9 Webhooks (`_lib/webhooks.js`, `api/webhooks.js`, `api/cron/webhooks.js`, migration 0028)
Owners register an HTTPS address and a set of events.
- **Routes** (also under `/api/v1`): `GET /api/webhooks[?id=]`, `POST /api/webhooks`, `POST ?id=&test=1`, `PATCH ?id=`, `DELETE ?id=`. The `?id=` form matches the rest of the API (Pages routing does not serve `/:id` for these files).
- **Secret**: `whsec_…`, shown once at creation, stored AES-GCM encrypted with `MFA_ENCRYPTION_KEY`. Without that key, creating a webhook returns 503.
- **Signing**: `X-PRVAIL-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`, plus `X-PRVAIL-Event` and `X-PRVAIL-Delivery`. Receivers should verify the signature and reject old timestamps.
- **Safety**: public https hosts only (no IPs, local names, credentials or odd ports); redirects are not followed; 8 s timeout.
- **Reliability**: 3 attempts (retry after 1 min, then 5 min); 4xx refusals (except 408/429) fail at once; a per-webhook circuit breaker (held-back deliveries do not count as attempts); give up after 24 h; every give-up is also written to `failed_jobs` (queue `webhooks`). History in `webhook_deliveries`.
- **Events**:

  | Event | When |
  |---|---|
  | `ai_detected` | `/api/detect` returns `likely_ai` or `declared_ai` (verdict and file facts only, never the image) |
  | `report.ready` | A report snapshot is saved (`POST /api/snapshots`). Reports are otherwise generated on request, so this is the one asynchronous "ready" moment |
  | `article.matched` | Scheduled: new coverage of a client since the last run (the first run only sets the starting point) |
  | `sentiment.alert` | Scheduled: the last 24 h has at least 3 mentions and at least 50 % negative; at most once per client per day |
  | `daily.digest` | Scheduled: once per organisation per day from 09:00 Malaysia time |

  Scheduled events ride the existing news cron (`/api/cron/pull` runs `runWebhookJobs`); `/api/cron/webhooks` runs them on their own.
- **Known limits**: `article.matched` compares publication time with the last run, so an article published earlier but collected later is not announced; sentiment alerts rely on AI tags being present; there is no auto-disable of a permanently failing address (the breaker holds it back and the owner sees the failures in the delivery list).
- Webhooks and deliveries are exported without the secret and erased with the organisation.

### 3.10 Image analysis: two vision models, any image, forensic review
Both image modules (`/api/detect`, the AI-image check in the app, and `/api/vision/analyze`, the machine endpoint) ask **Qwen 3.8 27B** (`@cf/qwen/qwen3.8-27b`) and **DeepSeek V4.1 Flash** (`@cf/deepseek-ai/deepseek-v4.1-flash-1017`) about the same image at the same time (`_lib/vision-models.js`). DeepSeek is asked to reason at `low` effort (its default, `high`, is slow for a single picture) and needs the Workers Paid plan (20 requests a minute by default). Each call is logged to Analytics Engine (`ai.call`).
- **GLM-5.3 Flash is retired.** Cloudflare stopped serving it on 2026-11-20 (HTTP 410, code 5028), so it is no longer in the default list. A model that answers 410/5028 is remembered for the life of the isolate and skipped, so one that is retired later costs nothing. `AI_VISION_MODEL_A` and `_B` repoint a slot, and `_C` adds a third model, without a code change. The GLM-5.3 (non-Flash) model is not a drop-in: the Flash model is the first GLM with vision.
- **Forensic review** (`_lib/forensic.js`, used by the `ai_check` mode): a checklist over hands, faces, background, text, lighting, geometry and texture; each model must name what it sees and where, and rate each finding strong, weak or none. A model that found nothing gets a **second look**, which can raise its verdict only with at least two strong findings that name a region. The prompt does not tell the model to assume the image is fake, and the second look does not demand a number of findings: a model made to "find three things" finds three things, real or not, and this result may be shown to a client as "your image looks fake". Results carry the findings (tagged with their model), the evidence, each model's own verdict, and `rechecked`.
- **Combining:** for `/api/detect` the AI-likelihood is the average, the signs are pooled and a gap of 35 points or more is reported as a disagreement; verdict rules stay conservative (a high score still needs two named signs). For the forensic check the verdict is the middle of the models' verdicts, and Inconclusive when they are more than one step apart.
- **Image Authenticity Check screen:** the app cannot call `/api/vision/analyze` (machine-only, needs the secret), so `/api/detect` runs the same forensic review and returns it as `review.forensic` (overall verdict and confidence, `perModel` verdict and confidence, `findings` grouped into seven areas with region and strength, `evidence`, `failed` models with a reason, `rechecked`), alongside the older fields. The screen shows the verdict badge, one chip per model, the located findings (collapsible), the top evidence and a count of the reviewers; with one model it says confidence is reduced, and with disagreement it says Inconclusive. `verdict` for `/api/detect` is still decided by the file metadata and the conservative rules (a strong verdict needs two located findings).
- **Monitor: Image Analysis screen:** it sends the picture to `/api/ai`, which now asks every vision model too (`askVisionJson`) and merges the JSON replies: the first model's description, the union of identified objects, and the most cautious brand-safety rating (one "High-Risk" is never averaged away). The response carries `models` and `modelsFailed`. The format is judged by the bytes; HEIC, TIFF and the like get a clear "save it as JPEG or PNG" message. Text requests through the same route still use the text model.
- **Product rule: no screen and no browser response names which AI does what.** Reviewers are "Reviewer A", "Reviewer B" on screen and `r1`, `r2` in the response (`publicForensic` in `forensic.js`); a retired or failed model is just "unavailable"; the footer gives only a count; `/api/ai` does not say which models answered; the landing page note and methodology page say "an AI model" and name no provider. Real model ids exist only in server code, server logs and metrics. The machine endpoint `/api/vision/analyze`, which needs the operator's secret, still reports them. Tests fail if a model or provider name appears in the review view, in `/api/detect` or `/api/ai` responses, or in the PDF export.
- **One model down:** the other still answers and the response lists `modelsFailed`; confidence is then low.
- **Any image:** uploads are judged by their first bytes, not their label (JPEG, PNG, GIF, WebP, AVIF, HEIC, BMP, TIFF, SVG, ICO), up to 25 MB; provenance markers are read from the start and end of large files. The models read JPEG, PNG, WebP and GIF; for any other format the browser's JPEG copy is reviewed when there is one, and otherwise the result says the models could not look at it and only the metadata was checked.
- **Machine endpoint:** `image` may be a data URI of any image type or a web address. The server downloads addresses itself (public hosts only, redirects checked one by one, 25 MB cap, content must really be an image) and gives the models the picture, never the address. The audit log and `vision_analyses` record the host or "data-uri", never the image.
- **Not verified live:** the models were tested with stand-ins only. After deploy, make one real call and check `models` in the response.

## 4. Data and migrations
Numbered SQL files in `migrations/`, applied to production first (D1 console or connector) and recorded in `d1_migrations`; destructive statements need an explicit annotation. Recent: 0025 failed_jobs, 0026 audit user agent, 0027 vision org_id, 0028 webhooks.

## 5. Operations checklist
- **Secrets and variables**: `CRON_SECRET` (the same value on Pages and the cron Worker; redeploy Pages after setting it), `MFA_ENCRYPTION_KEY` (at least 32 characters; required for MFA and webhooks), `ADMIN_PASSCODE`, `QUEUE_PIPELINE=1` (optional), `RETENTION_ITEMS_DAYS` (optional, at least 30), GNews and AI Gateway settings.
- **Queue**: create `commet-tasks`; Pages binds `TASKS` as producer and the cron Worker is the consumer (`cron-worker/wrangler.jsonc`, see `cron-worker/README.md`). Redeploy the Worker after changes.
- **Crons**: every 30 minutes (news, webhooks, cleanup) and `0 19 * * *` (backup, retention).
- **Recovery**: D1 Time Travel for the database; R2 `backups/` for exports.
- **Embeddings**: changing the embedding model requires re-embedding all items.
- **Feeds**: the feeds API is operator-only; manage feeds from a platform-administrator account.
- **Before pushing**: `npm run verify` (migration check, typecheck, tests); `npm run build:registry` and `node scripts/route-map.mjs` after route changes.

---

## Appendix A — Vision analysis module (`/api/vision/analyze`)

Replaces the external Hunyuan API with native Workers AI models using your existing `AI` binding.

## Files

```
functions/
├── api/
│   └── vision/
│       └── analyze.js    # API endpoint: POST /api/vision/analyze
└── lib/
    └── vision.js          # Core vision library (importable functions)
```

## Models Used

| Model | ID | Role | Speed | Cost |
|---|---|---|---|---|
| **Moondream 3.1** | `@cf/moondream/moondream3.1-9B-A2B` | Fast tasks: caption, query, detect, point | ~480-770ms | $0.30/M in, $1.00/M out |
| **Llama 3.2 Vision** | `@cf/meta/llama-3.2-11b-vision-instruct` | Deep reasoning, AI-detection, complex analysis | ~2-5s | Higher |

## Quick Start

### 1. Initialize the D1 audit table (run once)

```bash
curl -X GET https://peranti.app/api/vision/analyze \
  -H "Authorization: Bearer YOUR_CRON_SECRET"
```

### 2. Caption an image

```bash
curl -X POST https://peranti.app/api/vision/analyze \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_CRON_SECRET" \
  -d '{
    "image": "https://example.com/news-photo.jpg",
    "mode": "caption"
  }'
```

### 3. Ask a question about an image

```bash
curl -X POST https://peranti.app/api/vision/analyze \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_CRON_SECRET" \
  -d '{
    "image": "https://example.com/news-photo.jpg",
    "mode": "query",
    "question": "Is there a corporate logo visible in this image?"
  }'
```

### 4. Detect objects

```bash
curl -X POST https://peranti.app/api/vision/analyze \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_CRON_SECRET" \
  -d '{
    "image": "https://example.com/news-photo.jpg",
    "mode": "detect",
    "target": "person"
  }'
```

### 5. Check if an image is AI-generated

```bash
curl -X POST https://peranti.app/api/vision/analyze \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_CRON_SECRET" \
  -d '{
    "image": "https://example.com/suspicious-image.jpg",
    "mode": "ai_check"
  }'
```

### 6. Full analysis (caption + objects + custom question)

```bash
curl -X POST https://peranti.app/api/vision/analyze \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_CRON_SECRET" \
  -d '{
    "image": "https://example.com/news-photo.jpg",
    "mode": "full",
    "options": {
      "includeCaption": true,
      "includeObjects": true,
      "includeAICheck": true,
      "customQuestion": "What is the overall sentiment of this scene?"
    }
  }'
```

## Using in your Pages Functions

You can also import the library directly in any other function:

```javascript
import { captionImage, detectAIGenerated, analyzeMedia } from "../lib/vision.js";

export const onRequestPost = async ({ request, env }) => {
  const { imageUrl } = await request.json();
  
  // Fast caption with Moondream
  const { caption } = await captionImage(env, imageUrl, "short");
  
  // Check if AI-generated (uses Llama Vision)
  const { verdict, evidence } = await detectAIGenerated(env, imageUrl);
  
  return Response.json({ caption, aiVerdict: verdict, evidence });
};
```

## Why this replaces Hunyuan

| | Hunyuan (external API) | Workers AI (native) |
|---|---|---|
| **Latency** | External network call (~1-3s) | Edge inference (~0.5-1s) |
| **Auth** | API key management | Built-in binding, no key needed |
| **Cost** | Per-call external pricing | Workers AI pricing (often cheaper) |
| **Reliability** | External service dependency | Cloudflare-managed, 100% uptime SLA |
| **Data privacy** | Data leaves Cloudflare | Zero data retention, stays on edge |
| **Rate limits** | External limits | Your own rate limiting via KV |

## Migration steps

1. Copy `functions/lib/vision.js` and `functions/api/vision/analyze.js` to your repo
2. Run `GET /api/vision/analyze` once to create the D1 audit table
3. Replace Hunyuan API calls in your existing code with imports from `lib/vision.js`
4. Remove `HUNYUAN_API_KEY` from your secrets once fully migrated
5. Deploy via your normal `git push` to `main`

---

## Appendix B — Regional Map data
The Regional Map (Monitor, Regional Map) shades each Malaysian state and federal territory by net sentiment (colour) and coverage volume (depth), with a list that zooms to a state. Outlines are in `public/data/malaysia-states.geojson` (about 85 KB, 16 shapes named as in `functions/_lib/states.js`), built by `scripts/build-malaysia-geojson.mjs` from geoBoundaries (gbOpen MYS ADM1, OpenStreetMap data, ODbL 1.0); the map credits OpenStreetMap contributors. If the file cannot be loaded the map falls back to circles at each state's centre.

The street basemap is OpenStreetMap's own tiles (no key). CARTO's free tiles, used before, now stamp "API KEY REQUIRED" on every tile. OpenStreetMap asks for light use only: if this view gets heavy traffic, move to a tile provider you have an account with (change `streetTiles()` in `index.tsx`; the page's CSP already allows image hosts over HTTPS). Dark mode darkens the street tiles with CSS and leaves outlines and markers alone.

---

## Appendix C — Feed dates
Berita Harian and Harian Metro write Malaysian local time (UTC+8) in their RSS dates but label it UTC, so their articles used to be stored about 8 hours in the future: they topped "Latest headlines", all showed "just now", and they inflated the last-24-hours counts. `correctPublished` in `functions/_lib/intel.js` now takes 8 hours off a date more than five minutes ahead (and uses "now" if it is still ahead). Migration 0029 repaired the 950 rows already stored. If a new feed shows the same symptom, check its date label first.

---

## Appendix D — PDF reports
Every "Export as PDF" button builds a report (`handleGenericPdfExport` in `index.tsx`, layout rules in `report-layout.ts`): a cover page (organisation, client, scope, date and time in Malaysia, a reference such as PRV-20261120-3FA9C2, and a contents list with page numbers), the results with each card kept whole on its page, a running header and "Page X of N" footer with the reference, and an "About this report" page (data sources, how tags are assigned, the Barcelona Principles and no AVEs, limits, plus notes for that report). The results are drawn once in light colours with buttons left out, then cut card by card. A card taller than a page is cut between lines of text, found by scanning the drawn image for a blank row. The cover and last page are drawn from HTML so any client name prints correctly. PDF properties carry the title, organisation and reference. Nothing in a report names an AI product.

## Appendix E — Article embeddings
Semantic search needs every article embedded at the size of the `commet-news` index (1024 values; an index size cannot change). The code used a model id that does not exist, so embedding failed silently on every run and most articles were never indexed. It now uses a multilingual model that produces 1024 values (`EMBED_MODEL`, `EMBED_DIM` in `functions/_lib/semantic.js`), checks every vector and the index size before storing anything, records a failure in `meta` (`embed_error`, `embed_error_at`, cleared by the next success), embeds up to 320 articles per run, and re-embeds every article once when the model changes (`EMBED_TAG`). To change the model later, change both and expect a full re-embed; to use a model of another size, recreate the index at that size first.
