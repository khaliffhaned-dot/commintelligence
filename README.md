# PRVAiL — Malaysian Communications Intelligence

A multi-tenant media and communications intelligence platform for Malaysian agencies and in-house teams. Built on Cloudflare Pages + Workers AI + D1.

**What it actually does today**

- **Public news coverage** — Configurable RSS sources (English, Malay, selected Chinese/Tamil and specialist outlets) stored in D1. AI-tagged for sector, sentiment, stakeholder audience and ONSA-style risk flags (scam, impersonation, racial/religious hate). Semantic search via Vectorize.
- **Client WhatsApp (the differentiator)** — A client pairs their own WhatsApp Business number. Meta delivers messages to the webhook. Text is minimised (phones/emails blanked), stored for 14 days under the organisation/client, and AI-tagged the same way as news. This is the only practical way to capture dark-social signals that public tools cannot see.
- **Bayesian signal fusion** — Public news + client WhatsApp (and social) evidence is combined via a Beta-Binomial model into a posterior net sentiment with credible interval and per-channel breakdown. Weights reflect source reliability. Exposed on client objectives as `fused` and via the `fused_sentiment` metric.
- **Social signals** — YouTube comments and Reddit posts (official APIs, credentials required). Same tagging and risk flags.
- **Measurement** — AMEC/Barcelona-aligned volume, sentiment shares, net sentiment, share of voice, plus Bayesian fused sentiment. Home-state pinning for East Malaysia focus.
- **Response drafting** — Brand voice + AI drafts. `POST /api/draft` accepts optional `coverage` (builds a factual brief from mentions), `holding: true` (calm non-committal holding statement), and `external: true` (creates an approval request before the draft is treated as final). Useful for agencies and comms teams that need to move from monitoring to a response without copy-paste.
- **Compliance posture** — PDPA data minimisation, audit log, owner-only export and organisation deletion, risk flags that are advisory only.

The platform is intentionally conservative: it does not scrape private groups, does not store phone numbers or WhatsApp IDs, and treats risk flags as prompts for a human, never automated action.

## Feed management (no code deploy required)

Sources live in the `feeds` table (migration `0022_feeds.sql`). Operators (owners) can:

- `GET /api/feeds` — list all sources with last health (last_ok, last_items, last_error, last_ts)
- `POST /api/feeds` `{ "name": "...", "url": "https://...", "lang": "en|ms|zh|ta" }` — add a new outlet
- `PATCH /api/feeds/<id>` `{ "active": 0 }` — disable a dead or noisy source
- `DELETE /api/feeds/<id>` — remove

The puller only polls `active = 1` feeds and writes health back on every run. Seed data contains the previously verified list.

## Setup

Workers AI is bound as `env.AI`. No third-party LLM proxy is required.

1. Cloudflare Pages project. Bind D1, Vectorize, and Workers AI.
2. Apply migrations before deploy: `npx wrangler d1 migrations apply <db> --remote`. **Apply 0022 before the code that reads the feeds table.**
3. Optional secrets: `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `YOUTUBE_API_KEY`, `REDDIT_CLIENT_ID` / `SECRET`, `GNEWS_API_KEY`, `TURNSTILE_*`.
4. Build command `npm run build`, output `dist`.

## Client WhatsApp, risk flags and home state

**Client WhatsApp (Monitor > Client WhatsApp).** A client connects its own WhatsApp Business number; Meta delivers the messages to `POST /webhooks/whatsapp`.

Operator set-up, once:

1. Meta for Developers app with the WhatsApp product.
2. Pages secrets: `WHATSAPP_VERIFY_TOKEN` and `WHATSAPP_APP_SECRET`.
3. Callback URL `https://<domain>/webhooks/whatsapp`, subscribe to `messages` (and `smb_message_echoes` if needed).
4. In the app an owner pastes the Phone number ID and completes pairing by sending the displayed code.

What is stored: minimised message text, time and direction. No phone numbers or WhatsApp IDs. 14-day retention. No access token stored (receive-only).

**Risk flags.** Every newly tagged item (news, social, WhatsApp) receives an advisory `risk` flag (`none`, `scam`, `impersonation`, `hate_racial`, `other_harmful`) and confidence. The classifier is conservative and judges only the text. Flags below the organisation threshold are hidden. `GET /api/risk` supports CSV export for client reports.

**Home state.** Clients can be pinned to a state or federal territory. Monitor and the map open on it.

Migrations `0015_whatsapp_risk.sql` and `0016_client_home_state.sql` must be applied before the code that reads the new columns is deployed.

## Sign-up bot check (Turnstile)

Off until both are set. Create a Turnstile widget, then set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET`.

## Drafting from coverage, holding statements and external approval

`POST /api/draft` accepts optional fields:

- `coverage`: `{ clientId, days? }` or `{ itemIds }` — builds a factual brief from matching mentions (negative and risk-flagged first).
- `holding: true` or `format: "holding"` — generates a calm, non-committal holding statement. Temperature is lower; the prompt forbids liability admissions and speculation.
- `external: true` plus `approverIds: ["userId", ...]` — creates an approval request (using the existing approvals flow) with the first variant as the body. The response includes `approvalId` and `approvalStatus: "pending"`. The draft is still returned immediately; the approval is the gate for treating it as final.

Example:

```json
{
  "coverage": { "clientId": "...", "days": 7 },
  "holding": true,
  "external": true,
  "approverIds": ["user-id-1"],
  "language": "en",
  "variants": 2
}
```

All existing limits, brand-voice rules and audit logging still apply. A pure `{ "brief": "..." }` request continues to work exactly as before.
