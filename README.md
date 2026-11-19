<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Communications Intelligence Platform
# Communications Intelligence Platform

A Vite/TypeScript SPA on **Cloudflare Pages** with one Pages Function, `functions/api/ai.js` (`POST /api/ai`), that holds the Tencent Hunyuan API key server-side and proxies every AI request. The browser never sees the key.

## Setup

1. Create a Hunyuan API key in the Tencent Cloud [TokenHub](https://www.tencentcloud.com/act/pro/tokenhub) console.
2. In Cloudflare: Pages project → Settings → Variables and Secrets → add a **secret** named `HUNYUAN_API_KEY` (production and preview).
3. Build command `npm run build`, output directory `dist`. Pushes to `main` deploy automatically.

## Run Locally

```
npm install
echo HUNYUAN_API_KEY=your-key > .dev.vars     # git-ignored local secret
npx wrangler pages dev dist --port 8788       # serves /api/ai (run `npm run build` first)
npm run dev                                   # Vite on :5173, proxies /api to :8788
```

## Client WhatsApp, risk flags and home state

**Client WhatsApp (Monitor > Client WhatsApp).** A client connects its own WhatsApp Business number; Meta delivers the messages to `POST /webhooks/whatsapp` (`functions/webhooks/whatsapp.js`, helpers in `functions/_lib/whatsapp.js`).

Operator set-up, once:

1. In Meta for Developers, use an app with the WhatsApp product. Business verification is Meta's requirement, not ours.
2. Set two Pages secrets (Settings > Variables and Secrets): `WHATSAPP_VERIFY_TOKEN` (a long random string you choose) and `WHATSAPP_APP_SECRET` (the app's App secret, at least 16 characters; it signs every delivery). Redeploy, because secrets reach only new deployments. Until both are set the webhook answers 404 and connecting is refused.
3. In WhatsApp > Configuration set the callback URL to `https://<your domain>/webhooks/whatsapp` and the verify token to the same value. Subscribe to `messages` (and `smb_message_echoes` if the client also uses the WhatsApp Business app, which is how outbound messages are reported).
4. In PRVAIL an organisation owner opens Monitor > Client WhatsApp, picks the client, pastes the **Phone number ID** (Meta > WhatsApp > API setup; not the phone number) and presses Connect. PRVAIL shows a pairing code; sending that code as a WhatsApp message to the client number switches the connection on. This proves the owner controls the number, so nobody can attach someone else's number ID. An unconfirmed connection expires after 24 hours.

What is stored: message text, time and direction, under the organisation and client. No phone numbers, WhatsApp IDs or names; digit runs that look like phone numbers and e-mail addresses in the text are blanked, and the message id is stored only as a hash. Messages are deleted after 14 days, when the connection is removed, and immediately stop being stored if "Include in coverage" is switched off. No access token is stored: receiving needs none. Ingestion is limited to 600 messages per number per hour; connecting, switching coverage, disconnecting and (hourly) ingestion are written to the activity log. Messages are AI-tagged by the scheduled social pull, like the other channels.

The clients' customers have not agreed to PRVAIL reading their messages: the agency needs the client's agreement and a lawful basis under the PDPA, and the privacy page should say so before this is switched on for real clients.

**Risk flags.** Every newly tagged headline, social post and WhatsApp message also gets `risk` (`none`, `scam`, `impersonation`, `hate_racial`, `other_harmful`) and a confidence, from the same classifier call (`functions/_lib/classify.js`). The prompt judges only the text itself and answers `none` when unsure. Flags are advice for a person: nothing is hidden or reported. Flags below the organisation's threshold (default 60%, owner-editable under Verify > Risk summary, audited) are not shown. `GET /api/risk` gives counts and items, and `?format=csv` a file for client reports. Items tagged before the migration have no assessment (shown as nothing, not as safe).

**Home state.** A client can have a home state or federal territory (client edit form). Monitor opens on it (news filter, whole-word headline match, same rule as the Insights map) and the map highlights it. Measure has no state dimension, so it is unchanged.

Migrations `0015_whatsapp_risk.sql` and `0016_client_home_state.sql` must be applied **before** the new code is deployed (`wrangler d1 migrations apply DB --remote`): sign-in reads the new `orgs.risk_min_conf` column.

## Sign-up bot check (Turnstile)

Off until both are set. Create a Turnstile widget in the Cloudflare dashboard (hostname peranti.app), then set `TURNSTILE_SITE_KEY` (plain variable) and `TURNSTILE_SECRET` (secret) on the Pages project. Sign-up then needs a passing token; if Cloudflare cannot be reached, sign-up is refused.
