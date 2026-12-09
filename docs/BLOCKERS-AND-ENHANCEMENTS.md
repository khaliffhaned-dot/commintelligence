# Blockers and enhancements

What stopped me finishing things end to end, what I found along the way, and what I would build next.

## Blockers (need you, not code)

| # | Blocker | Why it blocks | What to do |
|---|---|---|---|
| B1 | ~~Migrations 0017 to 0019 not applied to production.~~ **Done** (applied and recorded, then deployed; `/api/health` is ok). | | Always apply new migrations before pushing code that needs them. |
| B2 | ~~`MFA_ENCRYPTION_KEY` secret is not set.~~ **Done** (configured in production; `/api/health` reports `mfa: configured`, observed 2026-12-06 and 2026-12-07). | Two-step sign-in no longer reports "not available". | Keep the key secret and never change it casually: a change locks everyone out of the code step (see enhancement 10). |
| B3 | **No paid GitHub CI.** GitHub Actions is unavailable on the free account (billing lock), so the workflows were removed. | Cloudflare deploys on every push, and the pre-push hook is **per-clone**: `core.hooksPath` lives in `.git/config`, so every fresh clone starts with no gate at all. An unparseable `wrangler.jsonc` reached `main` this way on 2026-12-06 (`tests/queue.test.js` would have caught it). | **Partly done 2026-12-06:** the hook is enabled in the working clone, and `verify` now also runs lint at `--max-warnings 0`. **Still needs you:** set the Pages build command to `npm run check:migrations && npm run typecheck && npm run lint && npm test && npm run build` — the only gate that does not depend on a local clone. See `docs/DEPLOYING.md`. |
| B4 | **Claim Check has not been measured on real data.** | The 16 shipped eval cases cover only the safety floor. There are no "true" cases because they depend on what you have stored. | Add 20+ true claims from your Monitor feed and run `node eval/run.mjs` (needs a session cookie from a test account). |
| B5 | **The app has not been exercised in a browser against production.** | A local browser suite now exists and runs (`npm run test:visual`, 19 tests, Chromium installed 2026-12-06): it signs into the local harness and checks the briefing, the boot race, the invite blast, the layout and the brand. It is **not** chained into `verify`, and much of the front-end unit suite still regex-matches source, so a green `verify` alone does not prove a person can use the app. | After deploy, sign in to production and walk: Claim Check (run, review, history), Team (plan, two-step, export), and send one real invite once the mail relay is deployed. |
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
7. **SSO (SAML/OIDC)** and SCIM provisioning. (The viewer role already exists and is enforced in the API middleware.)
8. **Audit log export and webhook** to the customer's SIEM.
9. **Data export as a scheduled job** to the customer's own storage; a deletion grace period (for example 14 days) with an undo.
10. **Per-organisation retention settings** and encryption key rotation for `MFA_ENCRYPTION_KEY` (currently a change locks everyone out of the code step).
11. **Penetration test** and a security page for procurement.

**Product**
12. **Alerts**: notify a team when a new story matches a watched claim or a client's name with high risk.
13. **Shareable read-only report links** with expiry, built from the immutable snapshot.
14. **Plan and billing screen** with upgrade prompts at 80% of a limit (the usage card exists).
15. **Browser extension and WhatsApp forward**: "send me the rumour you received" and get the verdict back. This matches how misinformation actually reaches comms teams in Malaysia.
16. **Split `index.tsx`** into one file per view, with UI smoke tests. Measured 2026-12-06: 8,395 lines, and the eager JS bundle is
    1,061 kB (343 kB gzip) because every view ships on first load. Splitting by view is the largest single performance win available, and
    it is what makes UI smoke tests tractable. See "Measured 2026-12-06" in `docs/AUDIT-AND-SAAS-ROADMAP.md`.

**Operations**
17. Move hot rate-limit counters off D1 (Durable Object or KV).
18. Scheduled off-Cloudflare D1 exports, and a status page with incident history.
