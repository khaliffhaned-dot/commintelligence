# Live sources

Social posts reach the app as they are written, without waiting for a cron or a manual pull. Everything is **off until you switch it on** (`LIVE_SOURCES=on` in `cron-worker/wrangler.jsonc`). Nothing here has been deployed.

## What reads what

| Source | How it arrives | Needs |
|---|---|---|
| Telegram bot | Webhook `/webhooks/telegram` the moment a message is posted in a chat the bot was added to | A bot token (you create it with @BotFather) and a webhook secret |
| Telegram public channels | The queue reads each channel's public page `t.me/s/<name>` every minute | `TELEGRAM_PUBLIC_CHANNELS` (comma-separated names) |
| Threads | The queue runs one keyword search a minute (rotating through your watched terms, to stay under the daily query limit) | `THREADS_ACCESS_TOKEN`; the Meta app needs the `threads_keyword_search` permission (app review) |
| Bluesky | A Durable Object holds the public live stream (Jetstream) open 24/7 and keeps posts that mention a watched term | Nothing: public and free |
| News | Every 5 minutes (was 30), through the existing queue pipeline | Nothing new |

Only posts that mention a client name or watchlist term are stored. They go in `social_posts` (kept 14 days), are tagged by the same classifier as the news, and appear under Monitor, Social & forums. The header shows a "New coverage" button within 30 seconds of a newer story arriving.

**Not read:** LinkedIn and Facebook have no public search, and scraping them breaks their terms. Mastodon needs an access token on most servers and is not included. X and TikTok are paid or restricted and are not included.

## Switch it on (you do these; I do not create or see tokens)

1. Create the queue if it does not exist: `npx wrangler queues create commet-tasks`
2. In `cron-worker/`: `npx wrangler secret put THREADS_ACCESS_TOKEN` (skip if you do not use Threads).
3. Set `TELEGRAM_PUBLIC_CHANNELS` in `cron-worker/wrangler.jsonc` (public channel names only).
4. On the Pages project, add the secret `TELEGRAM_WEBHOOK_SECRET` (any long random string) and, to receive bot messages, register the webhook with Telegram:
   `https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://prvail.my/webhooks/telegram&secret_token=<the same secret>`
5. Set `"LIVE_SOURCES": "on"` in `cron-worker/wrangler.jsonc`, then `npx wrangler deploy` from `cron-worker/`.

## Cost and limits

- The Bluesky listener is one Durable Object that stays awake: roughly a few dollars a month of duration on the paid plan. Most Bluesky posts are not Malaysian, so a post is checked with a plain text match before it is parsed.
- Threads allows about 2,200 searches a day; one a minute is 1,440.
- A public Telegram page shows only the newest ~20 posts, so a channel is read every minute.

## Not verified live

The Jetstream connection from a Durable Object, the Threads search response shape and the Telegram public-page markup were written from their documentation and tested with sample data only. Check the first hour of logs after switching on.

## Email intake

Google Alerts, press-release lists, newsletters and agency clippings sent to an address you route to the cron Worker become coverage the moment they arrive. Only the **headline and link** are kept (never the email body), only from **allowed senders**, and only links that mention a watched client or term. They appear as ordinary news, with the outlet taken from the link.

Switch it on (you do these):

1. Cloudflare dashboard, your domain, **Email**, **Email Routing**: turn it on (it adds its DNS records).
2. **Routing rules**, create a custom address such as `alerts@peranti.app` with the action **Send to a Worker**, choosing `commet-workflow`.
3. In Google Alerts, set each alert's delivery to that address. Google sends a confirmation email first; if the sender is not allowed yet, set `EMAIL_ALLOWED_SENDERS` to include the sender, or confirm by temporarily allowing it.
4. In `cron-worker/wrangler.jsonc` set `"EMAIL_INTAKE": "on"`, and list other senders in `EMAIL_ALLOWED_SENDERS` (addresses or domains, comma separated). Deploy from `cron-worker/`.

Mail from any other sender is rejected at the door. If the sender checks (DKIM, SPF, DMARC) fail in the message headers, it is rejected too. Not verified live: the exact header Cloudflare adds for these checks, and Google's current alert layout.

## Page reader

Reads headlines from public pages that have no feed: an outlet's section page, a public forum's latest-topics page. Switch on by listing the pages in `PAGE_SOURCES` in `cron-worker/wrangler.jsonc` (https addresses, comma separated, at most 20) and `LIVE_SOURCES=on`. **Only pages on that list are ever read.** Every five minutes each is checked.

Rules it keeps, and does not get around:
- the site's `robots.txt` is read (and cached 6 hours); a path it disallows is skipped
- requests identify themselves as `PRVAiL-PageReader`
- a page that answers 401, 403 or 429, or shows a challenge or captcha, is left alone until the next round
- only links on the same site, with a headline of four or more words, that mention a client name or watchlist term are stored

A plain fetch is tried first (cheap). Only if it finds fewer than 3 headline links is Cloudflare Browser Run used to render the page. Browser Run is billed per browser hour and has limits by plan; check the [limits](https://developers.cloudflare.com/browser-run/limits/) before listing many JavaScript-heavy pages. Only add sites whose terms allow reading them, and respect their rate limits.

Not verified live: the exact shape Browser Run's `content` action returns to a Worker (the reader accepts HTML or JSON with a `result` field), and any particular site's markup.

## YouTube, Reddit, Instagram and TikTok

| Source | State | What you do |
|---|---|---|
| **YouTube comments** | Built and scheduled, but **no key is set in production**, so it collects nothing | Create a YouTube Data API key (Google Cloud) and set the Pages secret `YOUTUBE_API_KEY`; set the plain setting `YOUTUBE_CHANNEL_HANDLES` to the channels to watch (comma separated). Quota is 10,000 units a day; the scheduled run waits 20 minutes between collections to stay inside it. |
| **Reddit posts** | Built and scheduled, but **no credentials are set** | Create a Reddit "script" app and set the Pages secrets `REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET`; set `REDDIT_SUBREDDITS` (comma separated, up to 6, default `malaysia`). Reddit's own rules for commercial use apply: check them for your use. |
| **Instagram** | Built (hashtag search), off until configured | Needs an Instagram business or creator account linked to a Facebook page, and a Meta app approved for Instagram public content access. Set the Worker secret `IG_ACCESS_TOKEN` and the setting `IG_USER_ID`. It searches a hashtag made from each watched term (letters and digits only, so "Bank Negara" is #banknegara), one every five minutes, and keeps a post only if its caption names the term. Instagram allows 30 different hashtags a week; it rotates through the first 20. It cannot read comments or private accounts. |
| **TikTok** | **Not built** | TikTok has no public search that a commercial monitoring tool may use. Its Research API is limited to approved non-commercial researchers, and its Display API reads only the account that signs in. Until a licensed data source or a client-authorised account is available, log TikTok videos by hand in **Monitor, Clippings** (kind: Social, with the link and a screenshot hash). |

Not verified live: the Instagram Graph API version and permission names (written from Meta's documentation), and the YouTube and Reddit collectors against real accounts.

## Checking that each Telegram channel works

The cron worker records every channel read in the `channel_health` table (migration 0056). Open Monitor, then Telegram, and the **Channel status** card lists each channel as Working, Not reachable, No public preview, Not read lately or Not read yet, with a plain-words reason. "Check a channel now" reads any public channel on the spot without changing the record. The sandbox used to build this could not reach t.me, so the live state of the channels in `TELEGRAM_PUBLIC_CHANNELS` was not confirmed. Read the card after the first deploy.
