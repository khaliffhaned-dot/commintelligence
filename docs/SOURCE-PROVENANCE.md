# Source provenance

Where every piece of coverage comes from, how it is authorised, how long it is kept, and what may be said about it
commercially. Written for the grant pack and for the legal review that gates charging (blockers H4 / B6). Each row names the
code that implements it, so a reviewer can check the claim rather than trust it.

**Channel types**

- **Official API** — the platform's own documented interface, used within its quota and terms.
- **Consented official API** — an official API whose data exists only because the client connected their own account.
- **Public feed / page** — material the publisher makes public for syndication or reading; no account, no login, no scraping of private areas.
- **Licensed third party** — a vendor we pay or quota against; their licence, not the platform's, governs reuse.
- **Not available** — no lawful commercial channel today; deliberately absent.

## The table

| Source | Channel type | How it arrives | Authorisation / consent | Retention | Terms caveat | Production state |
|---|---|---|---|---|---|---|
| Malaysian news outlets | Public feed | Outlet RSS, every 5 min via the queue (`cron-worker`, `functions/api/cron/pull.js`) | None; feeds are published for syndication | Off unless `RETENTION_ITEMS_DAYS` set (min 30) | Syndication feeds are not a licence to resell the full text; commercial display needs the H4/B6 review | Live |
| Google News Malaysia | Public feed | `news.google.com/rss/search` (`functions/_lib/client-research.js:47`) | None; public RSS | As news | Same syndication caveat as outlets | Live |
| GNews.io | Licensed third party | `functions/_lib/gnews.js`, off until `GNEWS_API_KEY` | API key | As news | **Free plan is non-commercial only** (100 req/day, 12 h delay). A paid commercial plan or removal is required before charging | Built; key unset |
| YouTube comments | Official API | YouTube Data API v3 `commentThreads` (`functions/_lib/social.js`) | `YOUTUBE_API_KEY` + `YOUTUBE_CHANNEL_HANDLES`; 10,000 units/day, runs spaced 20 min | 14 days (`social_posts`) | Comments are public; API terms govern reuse and attribution | Built; **key unset** |
| Reddit posts | Official API | Reddit OAuth script app (`functions/_lib/social.js`) | `REDDIT_CLIENT_ID` / `REDDIT_CLIENT_SECRET` + `REDDIT_SUBREDDITS` (≤6) | 14 days | **Reddit's commercial-use rules apply**; check them for this use before charging | Built; **credentials unset** |
| Telegram, client chats | Consented official API | Bot API webhook `/webhooks/telegram` | Bot token (BotFather) + `TELEGRAM_WEBHOOK_SECRET`; the bot reads only chats it was added to | 14 days | Adding the bot is the consent; private chats never read | Built; **webhook unregistered** |
| Telegram, public channels | Public page | `t.me/s/<name>` newest ~20 posts each minute (`cron-worker/src/queue.js`) | `TELEGRAM_PUBLIC_CHANNELS`; public pages only | 14 days | Public web page, not an API; keep to public channels and rate limits | Built; **on in config for `PDRMsia_Official` and `BuletinTV3Official`, takes effect when the cron Worker is deployed** |
| WhatsApp, client groups | Consented official API | Meta WhatsApp Business Cloud API webhook `/webhooks/whatsapp` | `WHATSAPP_VERIFY_TOKEN` + `WHATSAPP_APP_SECRET`; the client pairs their own Business number with a code | 14 days (`wa_messages`) | Only the client's own consenting Business conversations; **private groups are never scraped** | Built; **secrets unset** |
| Facebook Pages, client mentions | Official API (Graph) | `/{page-id}/tagged` for each connected Page, read by the scheduled run (`functions/_lib/facebook.js`) | A Page access token per client with `pages_show_list`, `pages_read_engagement` and `pages_read_user_content` (App Review may apply); stored AES-GCM encrypted with `MFA_ENCRYPTION_KEY` | 14 days (`fb_mentions`) | Only Pages the client has given a token for; text, link and time only, no author names or IDs | Built; **no Pages connected** |
| Threads, client mentions | Official API | `/{threads-user-id}/mentions` for each connected profile, read by the scheduled run (`functions/_lib/facebook.js`) | A Threads access token per client with `threads_basic` and `threads_manage_mentions` (advanced access needs Meta App Review; before it only a tester's mentions return); stored AES-GCM encrypted with `MFA_ENCRYPTION_KEY` | 14 days (`fb_mentions`) | Public posts only; text, link and time only, no usernames | Built; **no profiles connected** |
| Threads | Official API | Keyword search, one term/minute (`functions/_lib/livesources.js`) | `THREADS_ACCESS_TOKEN` + Meta app review for `threads_keyword_search` | 14 days | ~2,200 searches/day; permission requires app review | Built; **token unset** |
| Bluesky | Public feed | Jetstream public live stream held by a Durable Object | None; public firehose | 14 days | Public stream; plain-text match before parse | Built; **Worker undeployed** |
| Instagram | Official API | Graph API hashtag search, one hashtag/5 min | `IG_ACCESS_TOKEN` + `IG_USER_ID`; business account + Meta approval | 14 days | 30 hashtags/week; **cannot read comments or private accounts** | Built; **token unset** |
| Social buzz (X, TikTok, YouTube, Reddit, Instagram) | Licensed third party | LunarCrush, on demand (`functions/api/social-pulse.js`) | `LUNARCRUSH_API_KEY`; 1 credit/check, cached 30 min | Not stored beyond cache | Ambient worldwide counts/mood and top posts only — **not depth, not Malaysian vernacular** | Requires key; on demand |
| Email intake (Google Alerts, clippings) | Consented feed | Cloudflare Email Routing → Worker; headline + link only | `EMAIL_ALLOWED_SENDERS`; DKIM/SPF/DMARC checked; body never stored | As news | Only allow-listed senders; the sender chose to send | Built; routing live on `prvail.my`, but every rule forwards to a mailbox, none to a Worker (observed 2026-12-07) |
| Page reader | Public page | Explicit `PAGE_SOURCES` allowlist, every 5 min; `robots.txt` respected; identifies as `PRVAiL-PageReader` | None; only listed public pages | As news | 401/403/429/captcha left alone; Browser Run fallback is billed | Built; **list empty** |
| Uploaded clips | Consented upload | Owner uploads audio/video; transcribed (`functions/api/audio*.js`) | The organisation's own upload | Clipping kept; analyses 180 days | Own content; no third-party rights implied | Live |
| X / Twitter | Not available | — | — | — | No commercial public search; paid API or a licensed vendor only | Absent by design |
| TikTok | Not available | — | — | — | Research API is non-commercial; Display API reads only the signed-in account. Manual clippings instead | Absent by design |
| Facebook / LinkedIn | Not available | — | — | — | No public search; scraping breaks their terms. Refused in `docs/LIVE-SOURCES.md` | Absent by design |
| Mastodon | Not available | — | — | — | Most servers require a token; not included | Absent by design |

## What this means before charging

1. **The news archive is the legal question, not the social feeds.** RSS syndication permits reading and linking; storing,
   embedding and displaying headlines commercially is what H4/B6 sends to counsel. Every social row above is either an
   official API within its terms or the client's own consented account, which is a much cleaner position.
2. **GNews's free tier cannot ship in a paid product.** Either buy a commercial plan or drop the collector before charging.
3. **Reddit's commercial rules and LunarCrush's licence are vendor terms**, separate from the platforms'. Read them as part
   of the same review.
4. **Retention is a promise, keep it.** Social and WhatsApp messages are deleted after 14 days; news retention is a
   platform-wide choice (`RETENTION_ITEMS_DAYS`, minimum 30) and is off by default. State whichever is configured in the
   privacy notice.
5. **Nothing here is a compliance certification.** This table describes channels and intent; counsel confirms the licences.

## Switching the built sources on

Configuration, not code. The authority is `docs/LIVE-SOURCES.md` (its webhook examples still say the old `peranti.app`
domain — use `https://prvail.my`). In short: set the provider secrets on the Pages project, register the Telegram and
WhatsApp webhooks, list `TELEGRAM_PUBLIC_CHANNELS` / `PAGE_SOURCES`, set `LIVE_SOURCES=on` in `cron-worker/wrangler.jsonc`,
and deploy the cron Worker. Until then only news, uploaded clips and on-demand LunarCrush are captured. `/api/health` does
not report source configuration; check the Social & forums view's configured flags and the first hour of cron logs.

**Email routing, observed 2026-12-07.** `prvail.my` has Email Routing active with catch-all, `noreply@`, `alert@` and
`hello@` rules, all forwarding to a personal mailbox. That is inbound only: intake additionally needs the `alert@` rule's
action changed to *Send to a Worker* (`commet-workflow`), and the Worker deployed. None of this configures **outbound**
sending — the relay or Cloudflare Email Service secrets are separate and remain unconfirmed, so nothing here should be read
as evidence that the app can send mail. The Worker that holds the `send_email` binding Pages cannot hold is `mail-relay/`
(deploy steps in its `wrangler.jsonc`); until it is deployed and `MAIL_RELAY_URL`, `MAIL_RELAY_SECRET` and `EMAIL_FROM` are
set on the Pages project, `sendEmail` returns `not_configured` and callers fall back to a copyable link.

## What we refuse, and why

Unofficial scraping catalogs and resellers (for example third-party "social media scraping APIs") are not integrated.
They contradict the refusals above, their data has no clean provenance for Claim Check and AMEC citations, and they break
whenever a platform changes its markup. Buying **licensed** platform data is a procurement and legal decision, not a code
change; this table is the place to record it if that happens.
