# Live crisis alerts (Cloudflare K2)

When a newly collected article names one of an organisation's clients and is tagged **Negative**, or carries a **risk flag** at or above the
organisation's own risk threshold (`orgs.risk_min_conf`, default 60), the organisation is told within about a minute instead of at the
next 30-minute run:

- a row in `alerts` (migration `0043_live_alerts.sql`), shown in the dashboard's **Needs attention** card as "Live alerts" with the time;
- the webhook event **`live.alert`** to every active webhook subscribed to it;
- one email per batch to the organisation's verified owners, when email is configured (`EMAIL` binding or the mail relay).

**Everything is off by default.** With `LIVE_ALERTS` unset (or anything other than `on`) the producer publishes nothing, the consumer
does nothing, `/api/alerts` answers `{ enabled: false, alerts: [] }` and the dashboard looks exactly as before. The 30-minute collection
and webhook path (`/api/cron/pull`, `article.matched`, `sentiment.alert`, `daily.digest`) is not changed.

## How it works

```
cron-worker (*/30)  ->  /api/cron/pull  ->  tagItems()  --produce-->  K2 stream "prvail_coverage"
cron-worker queue   ->  tagItems()      --produce-->            |
                                                                 |  subscription "prvail_alerts" (HTTP pull)
cron-worker (* * * * *)  drainAlerts(): consume -> POST /api/cron/alerts -> ack (or nack on failure)
                                                   processCoverageEvents(): match watchlists -> alerts row -> live.alert webhook -> email
```

| Part | Where |
|------|-------|
| Producer | `functions/_lib/livealerts.js` `publishCoverage()`, called at the end of `tagItems()` in `functions/_lib/ingest.js`, so the direct pull, the queue jobs and the backlog tagging all publish. One event per newly tagged article: `{ type: "coverage.tagged", v: 1, id, url, title, source, published_at, sentiment, sector, risk, risk_conf }`, header `event-type: coverage.tagged`. Never throws: a stream outage never fails collection. |
| Transport | A K2 binding `COVERAGE_STREAM` (`env.COVERAGE_STREAM.send(records)`) where one exists (cron-worker), otherwise the stream's HTTP endpoint `K2_PRODUCE_URL` (+ `K2_PRODUCE_TOKEN`). The K2 docs only document the binding for Workers; they say nothing about Pages Functions, so **the Pages app produces over HTTP**. |
| Consumer | K2 has **no push handler** for Workers: a subscription is read over HTTP (consume, a 5-minute lease, then ack or nack). `cron-worker/src/alerts.js` `drainAlerts()` runs on a one-minute Cron Trigger, reads up to 5 batches of 100 records, and forwards each batch to `POST /api/cron/alerts` (same `X-Cron-Secret` as the other cron routes). It acks only after the app answered 200 and nacks otherwise, so a batch is never lost. |
| Matching | `processCoverageEvents()` on the Pages side, so it has the app's database, `MFA_ENCRYPTION_KEY` (webhook signing secrets) and the mail relay. It reuses the watchlist rules from `functions/_lib/watchlist.js` (`compile`, `withClientName`, `parseStored`: whole-word brand terms in the headline, exclusions cancel). Articles published more than 2 days ago never alert (backlog and re-tags). |
| Idempotency | K2 is at-least-once. `alerts` is `UNIQUE (org_id, client_id, item_id)`; the insert is `INSERT OR IGNORE`, and the webhook and email only go out for rows that were really inserted. A redelivered batch creates nothing and sends nothing. |
| Read side | `GET /api/alerts`: the organisation's alerts from the last 7 days (max 20), filtered by client access (`clientScope`). |
| Data | `alerts` is in `ORG_TABLES` (exported and deleted with the organisation). |

## Setup (not done: needs the owner's approval)

Nothing below has been run. K2 is in **public beta** and needs the **Workers Paid** plan; check that it is enabled on the account first.
Replace `$ACCOUNT_ID`; keep tokens out of shell history.

### 1. API tokens

Create three account API tokens in the dashboard (My Profile -> API Tokens), scoped to this account:

| Token | Permission | Used by |
|-------|-----------|---------|
| setup | `K2 Config Write` | creating the stream (step 2) only; delete it afterwards |
| producer | `K2 Produce` | the Pages project (`K2_PRODUCE_TOKEN`) |
| consumer | `K2 Consume` | cron-worker (`K2_CONSUME_TOKEN`), and creating the subscription (step 3) |

### 2. Create the stream

Stream names allow only letters, numbers and underscores and cannot be renamed, so the name is **`prvail_coverage`** (not `prvail-coverage`).

```sh
curl -X POST "https://api.cloudflare.com/client/v4/accounts/$ACCOUNT_ID/k2/streams" \
  -H "Authorization: Bearer $K2_SETUP_TOKEN" -H "Content-Type: application/json" \
  -d '{"name": "prvail_coverage", "http": {"enabled": true, "authentication": true}}'
```

Note the `id` (32 hex characters, `$STREAM_ID`) and the `endpoint` (`https://$STREAM_ID.k2.cloudflarestorage.com`) in the answer.
Optional: shorten retention to 3 days (events older than 2 days are ignored anyway):

```sh
curl -X PATCH "https://api.cloudflare.com/client/v4/accounts/$ACCOUNT_ID/k2/streams/$STREAM_ID" \
  -H "Authorization: Bearer $K2_SETUP_TOKEN" -H "Content-Type: application/json" -d '{"retention_seconds": 259200}'
```

### 3. Create the subscription

Start at `latest`, so switching on does not alert on whatever was produced while testing.

```sh
export K2_ENDPOINT=https://$STREAM_ID.k2.cloudflarestorage.com
curl -X POST "$K2_ENDPOINT/subscriptions" -H "Authorization: Bearer $K2_CONSUME_TOKEN" -H "Content-Type: application/json" \
  -d '{"name": "prvail_alerts", "start_at": {"type": "latest"}}'
```

Note `result.id` (`$SUBSCRIPTION_ID`). Creating it again with the same settings returns the same id.

### 4. Apply the migration (before deploying the code)

```sh
npx wrangler d1 migrations apply commet-intel --remote
```

### 5. Pages project (`commet`): producer and the alerts endpoint

Set in the Pages project settings (Production), or:

```sh
npx wrangler pages secret put K2_PRODUCE_TOKEN --project-name commet      # the producer token
```

and add to `vars` in `wrangler.jsonc` (or the dashboard):

```
"LIVE_ALERTS": "on",
"K2_PRODUCE_URL": "https://<STREAM_ID>.k2.cloudflarestorage.com"
```

Then redeploy Pages. `MFA_ENCRYPTION_KEY` (webhooks) and the mail settings are already there if those features are in use.

### 6. cron-worker: consumer (and producer for queue jobs)

In `cron-worker/wrangler.jsonc`:

1. add the one-minute trigger: `"triggers": { "crons": ["*/30 * * * *", "0 19 * * *", "* * * * *"] }` (it must be exactly `* * * * *`, see `ALERTS_CRON` in `cron-worker/src/jobs.js`; any other new schedule would start a news run);
2. add to `vars`: `"LIVE_ALERTS": "on"`, `"K2_ENDPOINT": "https://<STREAM_ID>.k2.cloudflarestorage.com"`, `"K2_SUBSCRIPTION_ID": "<SUBSCRIPTION_ID>"`;
3. uncomment the binding so queue jobs (`QUEUE_PIPELINE=1`) publish too: `"k2": [{ "binding": "COVERAGE_STREAM", "stream": "<STREAM_ID>" }]`.

```sh
cd cron-worker
npx wrangler secret put K2_CONSUME_TOKEN      # the consumer token
npx wrangler deploy
```

`CRON_SECRET` and `APP_URL` are already set for the existing jobs.

### 7. Check it

- Pages logs: no `live alerts: publishing failed` lines after a pull.
- cron-worker logs: `live alerts {"batches":…,"acked":…}` once a minute when there is traffic.
- `curl "$K2_ENDPOINT/subscriptions/$SUBSCRIPTION_ID" -H "Authorization: Bearer $K2_CONSUME_TOKEN"` shows the subscription moving.
- In the app: a client whose name appears in a negative headline shows a "Live alerts" badge in Needs attention within a minute or two of the pull.
- Owners can subscribe a webhook to `live.alert` (Settings -> Webhooks).

### Switching it off

Set `LIVE_ALERTS` to `off` (or remove it) on Pages and on cron-worker and redeploy. Optionally remove the `* * * * *` trigger. Records left
on the stream expire with its retention; `alerts` rows stay until the organisation is deleted.

## What was not verified live

Everything was tested only with fakes (`tests/live-alerts.test.js`, node:test, in-memory D1):

- K2 itself: no stream, subscription, token or binding was created; the request and response shapes follow the K2 docs as read on
  2026-11-26 (beta; they may change).
- Whether a **Pages Function can hold a K2 binding** (not documented); the code uses HTTP produce on Pages for that reason.
- Which token permission **creating a subscription** needs (the docs show it on the stream endpoint; `K2 Consume` is assumed).
- Whether consume still works with `http.enabled: false` (not documented); the setup keeps HTTP enabled with authentication.
- Real email delivery and real webhook receivers for `live.alert`.
- Load: matching is one pass over every non-archived client (up to 5,000) per batch of up to 100 events; fine for today's numbers,
  worth revisiting if clients grow by an order of magnitude.

## Open points

- No retention rule for `alerts` yet (they are small, one per org + client + article); add one to `functions/_lib/retention.js` if needed.
- Alerts are not yet in the client portal or a dedicated page; the dashboard shows the latest 5 of the last 7 days.
- An unverified owner gets no alert email (deliberate: no mail to addresses that were never confirmed).

## Setup status (26 November 2026)

- Stream **`prvail_coverage`** created: id `eb5ca6f3132e4b989a8982b88c10230b`, endpoint `https://eb5ca6f3132e4b989a8982b88c10230b.k2.cloudflarestorage.com`,
  HTTP with authentication, no browser origins, retention 3 days.
- The subscription no longer needs creating by hand: `cron-worker` creates (or finds) **`prvail_alerts`** by name, starting at `latest`,
  on its first run (`subscriptionId()` in `cron-worker/src/alerts.js`). Set `K2_SUBSCRIPTION_ID` only to pin a different one.
- Settings are in `wrangler.jsonc` (Pages) and `cron-worker/wrangler.jsonc`. Still needed from the owner: the secrets `K2_PRODUCE_TOKEN`
  (Pages) and `K2_CONSUME_TOKEN` (cron-worker).

## WhatsApp alerts

Besides the email and the `live.alert` webhook, every new alert can go to the organisation's **opted-in WhatsApp recipients** (owners manage them under Members & Invites > WhatsApp alerts). Messages are sent as a template from ONE Business number, the operator's, through the WhatsApp Cloud API (`functions/_lib/wa-alerts.js`).

Operator setup, once:
1. In Meta Business settings create a System User with `whatsapp_business_messaging` and `whatsapp_business_management`, and generate a token that does not expire. Set it as the Pages secret `WHATSAPP_SEND_TOKEN`.
2. Set `WHATSAPP_SEND_PHONE_NUMBER_ID` to the sending number's Phone number ID.
3. Create and get approved a **Utility** template named `brand_mention_alert` (or set `WHATSAPP_ALERT_TEMPLATE`) with four body variables: `Brand alert: {{1}}. Source: {{2}}. Headline: {{3}}. Link: {{4}}`. Set `WHATSAPP_ALERT_LANG` if it is not `en`.
4. `MFA_ENCRYPTION_KEY` must be set: the numbers are stored encrypted with it.

An owner confirms for each number that the person agreed to receive alerts (WhatsApp's opt-in rule); the confirmation is recorded with the number. At most 5 alerts and 25 messages per organisation per batch go out; the rest stay on the dashboard. Alerts need `LIVE_ALERTS=on`.
