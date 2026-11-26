# All-time coverage archive (Cloudflare Basin)

Every tagged article is also streamed into a cheap long-term archive: an Apache Iceberg table in R2, written by **Basin Pipelines**,
catalogued by **Basin Catalog** and queried with **Basin SQL**. The Client Coverage screen's **All-time trend** card reads it, so
year-on-year questions ("Maybank's share of voice 2025 vs 2026") no longer depend on D1 keeping every article.

**It is off by default.** With `COVERAGE_ARCHIVE` anything but `on`, nothing is sent, `/api/archive` answers `{ enabled: false }`, and
the card shows "Archive not connected yet". Nothing in this branch creates or changes a Cloudflare resource; the steps below are for the
owner to run.

## What it does

| Part | File | What |
|------|------|------|
| Writer | `functions/_lib/archive.js` | After tagging, the articles just tagged are read back from D1 and sent to the stream in batches of 200. Called from the direct pull (`functions/api/pull.js`) and from the queue consumer (`cron-worker/src/queue.js`), so both collection paths archive. Errors are logged and swallowed; each send has a 5 s timeout. The pull reply gains `archived` and `archiveError` only when the archive is on. |
| Reader | `functions/api/archive.js`, `functions/_lib/archive-sql.js` | `GET /api/archive?clientId=…&granularity=year\|month[&from=&to=]`. Signed in; the client must be one this person may see (`canAccessClientId` + `loadClient`). Two Basin SQL queries over the REST API: per-period mentions, sentiment mix and competitor counts, and the top 10 outlets. Cached in KV (`CACHE`) for an hour per organisation, client, watchlist and period. 120 uncached requests per organisation per hour. |
| UI | `archive-trend.ts` (+ 3 lines in `index.tsx`) | "All-time trend" card on Client Coverage: By year / By month toggle, an ApexCharts line (mentions, and share of voice on a second axis when the client has competitors), totals and top outlets. |
| Backfill | `scripts/archive-backfill.mjs` | Streams the tagged articles already in D1, in id order, 500 a page. Dry run unless `--send`. Resumable with `--after <id>`. |
| Schema | `docs/coverage-archive.schema.json` | The stream schema. `tests/coverage-archive.test.js` fails if it and the writer's records differ. |

No D1 migration is needed (no `0045`): the backfill keeps its place by printing the last id, and live writing needs no state.

### What goes in the archive

Only shared coverage from `items`: `id, url, title, source, published_at (unix s), published_year, published_month ('YYYY-MM'), sector,
sentiment, audience, party, language, fetched_at, archived_at, schema_version`. `party` is a legacy column (no longer tagged) and
`language` is not known yet; both are usually null and kept so the schema need not change later (Basin streams are immutable). **Nothing
organisation-specific is ever written**: no org id, client, watchlist or tag review. Organisation scope is applied when reading.

### How the SQL is kept safe

Basin SQL's REST API takes one SQL string with no bound parameters, so `archive-sql.js` builds it defensively:
the table name comes from config and must match `namespace.table` (lowercase); columns are fixed in code; granularity picks one of two
fixed columns; period bounds are integers computed server-side; the period is capped (10 years, 36 months, nothing before 2000, nothing in
the future); watchlist terms are reduced to letters, digits and single spaces before use (so they cannot contain a quote or backslash) and
then quoted with `''` escaping as a second guard; at most 60 terms; every query ends in `LIMIT`. Matching is whole-word on a normalised
headline (substring for Chinese), close to the live screen's matching.

### Differences from the live Client Coverage numbers

- The archive holds news headlines only (not social posts), with the AI's tags; an organisation's own tag reviews are not applied.
- Counts use `COUNT(DISTINCT id)`, so an article sent twice (re-tag, resumed backfill) counts once.
- An article enters the archive when it is tagged; one that is never tagged is not archived.

## Cloudflare setup (owner, in this order)

Names used below: bucket `prvail-archive`, namespace `prvail`, table `coverage`, stream `prvail_coverage_stream`, sink
`prvail_coverage_sink`, pipeline `prvail_coverage`. Use a recent Wrangler (`npx wrangler@latest`); if `wrangler basin …` is not recognised,
update Wrangler first.

1. **R2 bucket**
   ```
   npx wrangler r2 bucket create prvail-archive
   ```
2. **Basin Catalog** on the bucket (note the warehouse name it prints, `<ACCOUNT_ID>_prvail-archive`)
   ```
   npx wrangler basin catalog enable prvail-archive
   ```
   Turn on automatic compaction for the table once it exists (dashboard: R2 → prvail-archive → Data Catalog), so queries stay fast.
3. **Catalog token for the sink**: an R2 API token with *R2 Storage Admin Read & Write* + *Basin Catalog Read & Write* (dashboard: R2 → Manage API tokens).
4. **Stream** (structured, schema from this repo, HTTP ingest with authentication on)
   ```
   npx wrangler basin pipelines streams create prvail_coverage_stream --schema-file docs/coverage-archive.schema.json
   ```
   If the command asks, enable HTTP ingest **with** authentication. Note the stream id and its ingest address
   `https://<STREAM_ID>.ingest.cloudflare.com`.
5. **Sink** (Iceberg table in the catalog)
   ```
   npx wrangler basin pipelines sinks create prvail_coverage_sink --type basin-catalog --bucket prvail-archive --namespace prvail --table coverage --catalog-token <CATALOG_TOKEN> --compression zstd --roll-interval 300
   ```
6. **Pipeline**
   ```
   npx wrangler basin pipelines create prvail_coverage --sql "INSERT INTO prvail_coverage_sink SELECT * FROM prvail_coverage_stream"
   ```
7. **Send token**: a Cloudflare API token with *Workers Pipelines Send* (for the HTTP ingest address).
8. **SQL token**: an R2 API token with *Basin Catalog Read* + *Basin SQL Read* + *R2 Storage Admin Read & Write* (Admin R&W is currently
   required even for read-only queries; check the Basin SQL docs).
9. **Pages project (the app)**. Plain settings go in `wrangler.jsonc` → `vars` (Pages drops plain settings set only in the dashboard):
   ```jsonc
   "COVERAGE_ARCHIVE": "on",
   "COVERAGE_STREAM_URL": "https://<STREAM_ID>.ingest.cloudflare.com",
   "BASIN_ACCOUNT_ID": "<ACCOUNT_ID>",
   "BASIN_BUCKET": "prvail-archive",
   "COVERAGE_ARCHIVE_TABLE": "prvail.coverage"
   ```
   Secrets (dashboard → Pages → commet → Settings → Variables, type *Secret*): `COVERAGE_STREAM_TOKEN` (step 7), `BASIN_SQL_TOKEN` (step 8).
   Pages Functions write over the HTTP ingest address; the docs do not list a Pipelines binding for Pages, so none is used there.
10. **cron-worker** (only matters with `QUEUE_PIPELINE=1`, when the queue consumer does the tagging). In `cron-worker/wrangler.jsonc`:
    ```jsonc
    "vars": { "APP_URL": "https://peranti.app", "COVERAGE_ARCHIVE": "on" },
    "pipelines": [{ "stream": "<STREAM_ID>", "binding": "ARCHIVE_STREAM" }]
    ```
    then `cd cron-worker && npx wrangler deploy`. (The binding uses the stream id, under `"stream"`.)
11. **Deploy the app**, wait 5–10 minutes after the next pull (the first flush creates the table and takes 3–7 minutes), then check:
    ```
    export WRANGLER_BASIN_SQL_AUTH_TOKEN=<SQL_TOKEN>
    npx wrangler basin sql query "<ACCOUNT_ID>_prvail-archive" "SELECT COUNT(*) AS n, MAX(published_month) AS latest FROM prvail.coverage"
    ```
    Also run the series query once with `EXPLAIN` in front (free) to confirm Basin SQL accepts `regexp_replace(..., 'g')`, `concat`,
    `strpos` and `COUNT(DISTINCT CASE …)` (see "Not verified live").
12. **Backfill** (once, after step 11 shows rows arriving). Dry run first:
    ```
    CLOUDFLARE_ACCOUNT_ID=<ACCOUNT_ID> CLOUDFLARE_API_TOKEN=<D1_READ_TOKEN> D1_DATABASE_ID=cc47c154-7607-47a5-b3b2-17ad89b26373 node scripts/archive-backfill.mjs
    ```
    Then send (add `COVERAGE_STREAM_URL` and `COVERAGE_STREAM_TOKEN`):
    ```
    ... COVERAGE_STREAM_URL=https://<STREAM_ID>.ingest.cloudflare.com COVERAGE_STREAM_TOKEN=<SEND_TOKEN> node scripts/archive-backfill.mjs --send
    ```
    If it stops, rerun with `--after <last id printed>`. The D1 token needs *D1 Read* only; nothing is written to D1.

**To switch it off**: set `COVERAGE_ARCHIVE` to `off` and redeploy. The table and data stay in R2.

**To change the schema later**: streams, sinks and pipelines are immutable. Create `prvail_coverage_v2_*` resources and a new table, bump
`ARCHIVE_SCHEMA_VERSION`, point `COVERAGE_STREAM_URL` / `COVERAGE_ARCHIVE_TABLE` at the new ones, and backfill from the old table.

## Expected monthly cost (about 3,000 articles a day)

About 90,000 records a month at roughly 400 bytes of JSON each: **about 36 MB a month** into the pipeline.

| Item | Usage a month | Price (Nov 2026 docs) | Cost |
|------|---------------|-----------------------|------|
| Stream ingress | 36 MB | free | $0 |
| SQL transform (the pass-through counts) | 36 MB | 50 GB included (Workers Paid), then $0.04/GB | $0 |
| Iceberg sink | 36 MB | 50 GB included, then $0.06/GB | $0 |
| R2 storage | grows ~10–15 MB/month compressed; ~0.5 GB after 3 years | first 10 GB free, then $0.015/GB-month | $0 |
| Basin Catalog operations / compaction | small | 1M ops and 10 GB compaction included | $0 |
| Basin SQL scanned | ~1,000 uncached queries × up to ~100 MB (after 3 years) ≈ 100 GB, min 10 MB a query | 10 GB included, then $2.50/TB | ≈ $0.25 |
| KV (cache) | a few thousand writes | within included | $0 |

**Expected total: under $1 a month**, dominated by Basin SQL once several years of data exist. The one-off backfill of the current D1
(about 12 MB) is also free. A spike (many organisations opening the card for new periods) is bounded by the KV cache and the
120-per-organisation-per-hour limit.

## Not verified live

Nothing here has run against real Basin resources (none were created). Specifically unverified:

- That Basin SQL accepts every function the queries use: `regexp_replace(x, '[^\p{L}\p{N}\p{M}]+', ' ', 'g')`, `concat`, `strpos`,
  `COUNT(DISTINCT CASE WHEN … THEN id END)` and CTEs. These are DataFusion functions and the docs list CTEs and CASE, but check with
  `EXPLAIN` (step 11). If the regex is refused, the fallback is plain `strpos(lower(title), 'term')` substring matching in `archive-sql.js`.
- That the backslash in the regex literal reaches the engine unchanged (standard SQL strings treat `\` literally).
- The exact Wrangler flags for `streams create` (HTTP auth prompt) and `sinks create`; check `npx wrangler basin pipelines --help`.
- Response shape of the Basin SQL REST API (`result.rows`) and of the D1 REST query API used by the backfill — taken from the docs.
- Ingest limits per request (batches are 200 rows, about 80 KB) and whether Pages Functions can hold a Pipelines binding (not used).
- Live tests only use fakes for the stream and the SQL API; the UI card was type-checked, not opened in a browser.

## Setup status (26 November 2026)

- Bucket **`prvail-archive`** created and Basin Catalog enabled (warehouse `430fc8aa883db46b0e93f54d857ed77a_prvail-archive`).
- Sink **`prvail_coverage_sink`** writes the Iceberg table **`default.coverage`** (namespace `default`; `COVERAGE_ARCHIVE_TABLE` is set to match). Pipeline **`prvail_coverage`** (id `0580181c9c724390985a8ab2f4297da8`) is running.
- Stream **`prvail_coverage_stream`** created from the schema: id `1549eb6af48f48f3aa290c8707d4dc9a`, ingest address
  `https://1549eb6af48f48f3aa290c8707d4dc9a.ingest.cloudflare.com`, HTTP with authentication, no browser origins.
- In `cron-worker` the archive's binding is named **`ARCHIVE_STREAM`** (not `COVERAGE_STREAM`, which is the live-alerts K2 binding).
- Still needed from the owner: the sink (it takes the catalog token), then the pipeline, and the secrets `COVERAGE_STREAM_TOKEN` and
  `BASIN_SQL_TOKEN` (Pages).
