# Blockers and enhancements

What stopped me finishing things end to end, what I found along the way, and what I would build next.

## Blockers (need you, not code)

| # | Blocker | Why it blocks | What to do |
|---|---|---|---|
| B1 | **Migrations 0017, 0018, 0019 are not applied to production.** | The new code reads `orgs.plan` and the MFA columns. Deploying before the migrations breaks every sign-in. | `npx wrangler d1 migrations apply commet-intel --remote`, then deploy. `/api/health` shows `"schema": "behind"` until it is done. |
| B2 | **`MFA_ENCRYPTION_KEY` secret is not set.** | Two-step sign-in reports "not available" until it is. This is deliberate: it will not store authenticator secrets in plain text. | Generate a 32+ character key (command in `docs/RUNBOOK.md`) and add it as a Pages secret. Do not change it afterwards. |
| B3 | **CI and deploy workflow need GitHub and Cloudflare credentials.** | `.github/workflows/deploy.yml` needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, a `production` environment and branch protection. Until then Cloudflare's Git integration keeps deploying on every push, without waiting for tests. | Follow the one-time setup in `docs/DEPLOYING.md`. |
| B4 | **Claim Check has not been measured on real data.** | The 16 shipped eval cases cover only the safety floor. There are no "true" cases because they depend on what you have stored. | Add 20+ true claims from your Signal Feed and run `node eval/run.mjs` (needs a session cookie from a test account). |
| B5 | **I could not run the app against the live site.** | It needs your sign-in. I verified with 151 automated tests and parse and type checks, not in a browser. The local `vite build` also fails inside OneDrive. | After deploy, sign in and walk: Claim Check (run, review, history), Team (plan, two-step, export). Move the repo out of OneDrive. |
| B6 | **Legal items.** | Content licensing and the privacy and terms placeholders need a lawyer. See `docs/LEGAL-CHECKLIST.md`. | Engage counsel before you take payment. |
| B7 | **Uptime monitoring and a restore drill.** | They need your accounts and a scratch database. | Set a monitor on `/api/health`. Run the restore drill in `docs/RUNBOOK.md`. |
| B8 | **Billing provider.** | Needs your bank, tax and entity details. | Decide Stripe, a local gateway, or manual invoicing (see the roadmap). |

## Things I found and fixed on the way

- `/api/claim` had no burst limit and no plan limit, and I added a monthly plan quota to the AI and image endpoints too.
- A failed claim check reached the browser as a non-JSON page. Fixed: it always answers in JSON.
- The first version of the two-step lockout counted successful sign-ins, which would have locked out busy users. It now counts failures only.
- A migration safety check caught that the plans migration updates every row. It now carries an explicit annotation, and the checker rejects annotations with no reason.

## Enhancements, in the order I would do them

**Trust and quality**
1. **Full-article evidence**, not just headlines. Fetch and store the text of cited articles (subject to licensing, B6), so verdicts rest on what a story says, not its title.
2. **A fact-checker source layer**: ingest published fact-check feeds (for example from Malaysian fact-checking services) as a separate, labelled evidence type and show it first.
3. **Corrections and takedown workflow** for named people and organisations, and a public methodology page.
4. **Growing evaluation set** with a scheduled weekly run that alerts on regressions.
5. **Retrieval tuning**: the similarity threshold (0.45) and ten-to-fifteen matches are guesses. Tune them against the eval set.

**Enterprise**
6. **Organisation policy "require two-step sign-in"** for all members, and an owner view of who has it on.
7. **SSO (SAML/OIDC)**, SCIM provisioning, and a viewer role.
8. **Audit log export and webhook** to the customer's SIEM.
9. **Data export as a scheduled job** to the customer's own storage; a deletion grace period (for example 14 days) with an undo.
10. **Per-organisation retention settings** and encryption key rotation for `MFA_ENCRYPTION_KEY` (currently a change locks everyone out of the code step).
11. **Penetration test** and a security page for procurement.

**Product**
12. **Alerts**: notify a team when a new story matches a watched claim or a client's name with high risk.
13. **Shareable read-only report links** with expiry, built from the immutable snapshot.
14. **Plan and billing screen** with upgrade prompts at 80% of a limit (the usage card exists).
15. **Browser extension and WhatsApp forward**: "send me the rumour you received" and get the verdict back. This matches how misinformation actually reaches comms teams in Malaysia.
16. **Split `index.tsx`** into one file per view, with UI smoke tests.

**Operations**
17. Move hot rate-limit counters off D1 (Durable Object or KV).
18. Scheduled off-Cloudflare D1 exports, and a status page with incident history.
