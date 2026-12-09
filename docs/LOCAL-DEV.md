# Running PRVAiL locally

Nothing here touches production. The local backend is a stand-in: the same middleware and route handlers as the tests, over an in-memory database (so data disappears when it stops), with a fake AI that answers canned JSON.

## One-time

```powershell
npm ci
```

## Check the API (first request)

```powershell
node scripts/dev-harness.mjs
```

It serves `/api` on <http://127.0.0.1:8788> (set `HARNESS_PORT` for another port) with one organisation, one client and some stored headlines. Sign in once by opening <http://127.0.0.1:8788/__login> (it sets the session cookie), then call any route, for example:

```powershell
curl.exe -c cj.txt http://127.0.0.1:8788/__login
curl.exe -b cj.txt "http://127.0.0.1:8788/api/feed?routine=hide&limit=5"
curl.exe -b cj.txt http://127.0.0.1:8788/api/clippings
```

Writes need the header `X-Requested-With: fetch` and a JSON body.

## See the screens

In a second terminal, run the front end and proxy `/api` to the harness:

```powershell
npm run dev
```

Then open the Vite address, visit `/__login` on the harness port once, and use the app. (If the browser cannot sign in across the two ports, call the API directly as above, or run the checks in `tests/`.)

## Before you commit

```powershell
npm run verify
```

## What is real and what is not

- Local: the database (in memory), the routes, the middleware, the screens.
- Not local: Cloudflare D1, KV, Queues, Durable Objects, Browser Run, the AI models, email and the live sources (Telegram, Threads, Instagram, YouTube, Reddit). Those need the real account and the secrets described in `docs/LIVE-SOURCES.md`. Anything that depends on them is unverified until it runs against Cloudflare.
- Secrets: put real values only in `.dev.vars` (ignored by Git) or set them with `wrangler secret put`. Never commit them.
