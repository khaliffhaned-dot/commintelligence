# API changelog

The API is **v1**. Its address is `/api/<route>`, and also `/api/v1/<route>`: the same routes, with the same rules and answers. Every
response carries an `X-API-Version: 1` header. The list of routes is `docs/API.md`.

## How changes are made

- **Not breaking, can happen at any time:** a new route, a new optional parameter, a new field in an answer, a new value where clients
  already have to cope with unknown values. Clients must ignore fields they do not know.
- **Breaking, never in v1 once this policy applies:** removing or renaming a route, a parameter or a field; changing a field's type or
  meaning; changing a status code a client could depend on; requiring a credential that was not required.
- A breaking change is introduced as a new version (`/api/v2/...`). v1 keeps working alongside it for at least six months, and the
  change and its date are recorded here first.
- The WhatsApp webhook (`/webhooks/whatsapp`) is not versioned: its address is registered with Meta.

## 2026-12-04

Not breaking (optional fields and response fields on an existing route; new route):

- **`POST /api/draft`** now accepts an optional `coverage` object: `{ clientId, days? }` or `{ itemIds: [...] }`. When present, the server builds a factual brief from the matching recent mentions (negative and risk-flagged first) and uses it as the brief, or appends it to a user-supplied brief. The answer gains an optional `briefSource` field (`coverage` or `brief+coverage`).
- **Holding statements:** `holding: true` or `format: "holding"` generates a calm, non-committal holding statement. The system prompt forbids liability admissions, speculation and invented facts. Temperature is lower. Defaults to 2 variants.
- **External approval gate:** `external: true` plus `approverIds` (1–5 member user ids) creates an approval request in the existing approvals table, using the first variant as the body. The answer gains `approvalId` and `approvalStatus: "pending"`. The draft is still returned immediately; the approval is the gate for treating it as final for external use. Approvers must be organisation members.
- **`GET /api/attention`** returns a ranked list of what needs a person today: 3R issues (last 24 h) that name a client of this organisation, overdue pitch follow-ups, approvals waiting on the current user, and high-confidence risk flags on news. Each item has a suggested primary action. Advisory only. Used by the Today view.
- All previous limits, brand-voice handling and audit behaviour are unchanged. A pure `{ brief: "..." }` request continues to work exactly as before.

## 2026-11-20

Not breaking (new routes and a new plan metric):

- **`POST /api/draft`** writes campaign copy (headline, body, call to action, hashtags) as 1 to 5 variants, in English, Malay, Chinese or Tamil, in the organisation's brand voice. Body: `{ brief, language?, tone?, brand?, format?, variants?, quality? }`. `quality` is `standard`, `fast` or `polish`. The answer is `{ success, id, drafts, language, latencyMs, note? }` and never names the model. Limits: 20 a minute per person (429, `Retry-After: 60`) and a monthly plan allowance (402, metric `draft`).
- **`GET /api/draft`** lists the organisation's recent drafts.
- **`GET /api/brand-voice`** and **`PUT /api/brand-voice`** (owner only) store the organisation's tone, banned words, reading level and up to three example texts.
- The plan usage list gains a **`draft`** metric ("Campaign drafts").
- **`GET /api/client-coverage?...&export=csv`** returns every mention in the period as a CSV file (spreadsheet formulas defused). Each download is written to the audit log as `coverage.export`. The header `X-Rows-Truncated: 1` says the period held more stories than one request reads.
- **`coverage.previous`** is new in the answer of `GET /api/client-coverage`: the counts for the period of the same length just before this one (`mentions`, `positive`, `neutral`, `negative`, `tagged`, `netSentiment`, `competitors`, `from`, `to`), or `null` for "all time" and whenever either period was cut short.
- **`GET /api/client-coverage?portfolio=1&days=7|30`** returns every client the person may see side by side (up to 50): for each, `mentions`, sentiment counts, `previous` (the period before, or `null`), a per-day `series`, the `latestNegative` story and whether the numbers cover only the newest stories (`partial`). `&refresh=1` skips a five-minute cache kept per person; `&export=csv` downloads it and is written to the audit log. Limited to 30 requests an hour per organisation.
- **`GET /api/audio`** lists the organisation's audio clips with their mention counts, and **`GET /api/audio?id=...`** returns one clip's transcript segments and mentions (sentiment is an AI estimate with a confidence). **`GET /api/audio-file?id=...`** streams the clip's audio to the signed-in organisation, with `Range` support for seeking.
- **`POST /api/audio?source=...&language=auto|en|ms|zh|ta`** (body: the audio file, up to 8 MB, content type `audio/*`) stores a clip, transcribes it, finds mentions of the organisation's clients and rates each mention. Answer: `{ ok, id, durationSec, mentions }`. Limited to 10 clips an hour and a monthly plan allowance (402, metric `audio_clip`). **`DELETE /api/audio?id=...`** removes a clip, its transcript, mentions and file. `GET /api/audio` now also returns `maxBytes`.
- **Video clips:** `POST /api/audio` accepts `&kind=video` (the body is still audio: the screen takes the sound out of the video in the browser). `GET /api/audio` and `GET /api/audio?id=...` now return `kind`, and the clip also returns an AI `summary` (or null) and up to five `topics`.
- **`POST /api/audio-frames?id=...`** (`{ frames: [{ t, data }] }`, up to 6 JPEG frames from a video clip) reads on-screen text and logos and adds a mention where a client is named or shown. Counts one AI request. Each mention from `GET /api/audio?id=...` now has `via`: `speech` or `screen` (on-screen mentions are never rated).
- **`PATCH /api/snapshots?key=...`** (owner only) approves a saved measurement snapshot: it records who approved it, when, and a SHA-256 fingerprint of the file at that moment (the first approval stands). `GET /api/snapshots` now returns `approval` (or null) for each snapshot.
- **`GET /api/social-pulse?clientId=...`** returns live worldwide social buzz for the client's name (or a term from its watchlist with `&term=`): `mentions`, `interactions`, `contributors`, a 0 to 100 `sentiment` (or null) and `byNetwork`. Needs the server secret `LUNARCRUSH_API_KEY` (503 `not_configured` without it). Cached 30 minutes per topic and limited to 30 uncached checks an hour per organisation. Add `&posts=1` to get the top posts behind the numbers instead (`posts`: up to 8, each with `title`, `url`, `network`, `creator`, `interactions`, `at`), cached separately. Trial accounts are limited to 5 uncached lookups a day (429, code `trial_daily_limit`); results reused from the cache do not count.
- **Behaviour fix:** when one source hit the row cap, `coverage.coveredFrom` is now the oldest date that source really reached (it used to be the oldest row of any source), and rows older than that from other sources are left out so every figure covers the same stretch of time. Tamil and other combining-mark scripts no longer match halfway through a longer word.

## 2026-11-19

The versioning policy starts today. The changes below were made on the same day, **before** it applied; several of them are behaviour
changes a client of the API could notice. They are listed so nobody has to discover them.

**Added**
- `/api/v1/*` as the versioned address of every route; `X-API-Version` on every response.
- `POST /api/cron/backup` (scheduler only): daily backup to R2, with retention. See `cron-worker/README.md`.
- `POST /api/admin/erase-tenant` (platform administrator only): erase one organisation and everything it owns.
- `GET /api/health?deep=1` with the scheduler's `X-Cron-Secret`: also runs a tiny real model call.
- `POST /api/client-detect` accepts `{ "description": "..." }` instead of a website, to suggest an industry for a site that cannot be read.
- `GET /api/client-coverage`: `coverage.terms` lists each search term with its match count and a warning if it looks wrong.
- Audit log: new actions `logout`, `risk.export`, `vision.analyze`, `backup.completed`, `backup.failed`, `org.erased`, `circuit.open`,
  `circuit.half_open`, `circuit.closed`; entries now record the user agent.

**Changed (behaviour a client could notice)**
- `/api/vision/analyze` (and anything under `/api/vision/`) is authenticated by the platform: `Authorization: Bearer <CRON_SECRET>`,
  refused if no secret is configured. The admin passcode is no longer accepted as a token.
- `POST /api/client-detect`: a website that cannot be read answers **422** (it was 502); an unexpected failure answers **500** (it was 502).
  A bare domain (`example.com`, `www.example.com/about`) is accepted; it no longer has to start with `https://`. The same applies to the
  `website` field when saving a client. The answer gains `via` (`site`, `archive` or `description`) and `archivedAt`.
- `GET /api/health`: gains `status` (`healthy`, `degraded`, `unhealthy`); `checks` gains `cache`; `search` and `storage` are now live
  checks (`ok`, `fail` or `missing`) instead of `configured`/`missing`. `ok` and the 503 rule are unchanged: only the database and the
  schema make it 503.
- `PATCH` and `DELETE /api/feeds` take the feed in `?id=`. The path form (`/api/feeds/<id>`) never worked on this platform.
- `POST /api/cron/pull`: with `QUEUE_PIPELINE=1` the news pull queues one job per feed; the answer keeps its shape and gains
  `news.queued` and `news.mode`. Off by default.

**Not changed**
- No route was moved or renamed. Existing `/api/<route>` addresses behave as before.
