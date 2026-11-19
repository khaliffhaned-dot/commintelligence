# Legal and compliance checklist (for your lawyer)

This is a work list, not legal advice. Each item names what the product does today, so a Malaysian lawyer can review it quickly.
The draft pages in `public/privacy.html` and `public/terms.html` still contain `[bracketed]` placeholders that must be filled before launch.

| # | Question for counsel | What the product does today | Status |
|---|---|---|---|
| 1 | **PDPA 2010 notice and consent.** Are the privacy notice, consent checkbox and purposes adequate? | Sign-up shows a consent checkbox linking to the draft privacy policy and terms. | Draft, needs review |
| 2 | **PDPA amendments (2024).** Do breach notification, a data protection officer and data portability apply to you, and from when? | Self-serve export and deletion exist; no breach-notification procedure or DPO is named. | Open |
| 3 | **Cross-border transfer.** Data is processed on Cloudflare infrastructure that may be outside Malaysia, including AI models. | Stated in the privacy policy; no regional pinning. | Open |
| 4 | **Content licensing.** Headlines are collected from outlet RSS feeds, a licensed news API, YouTube comments and Reddit, then stored, embedded and shown to paying customers. | Outlet names and links are shown; headlines only, not full articles; social posts deleted after 14 days. | **Needs review before charging** |
| 5 | **Platform terms.** YouTube API Services terms and Reddit's data API terms for commercial use and for storing derived data. | Comments are collected without author names. | Open |
| 6 | **Defamation and harm from verdicts.** A verdict can name a real person or organisation ("Contradicted", "Supported"). | Every result says it is decision support from stored headlines; a person reviews it; the original verdict is kept; spread and sources are linked. | Review wording, add a corrections and takedown process |
| 7 | **Acceptable use.** Customers could misuse monitoring or claim checks to target individuals. | Terms draft; no technical controls. | Review the terms, consider a complaints route |
| 8 | **Customer contracts.** Enterprise buyers will ask for a Data Processing Agreement, a list of sub-processors (Cloudflare and its AI model providers), liability limits, SLA, and exit terms. | Not written. | Open |
| 9 | **AI model licence terms.** Models are used through Cloudflare Workers AI. | Prompts are not used by you for training. | Confirm Cloudflare's current terms and the model licences allow your use |
| 10 | **Retention.** Policy needs concrete periods for claim records, audit logs and deleted-organisation backups. | Audit log 400 days; social posts 14 days; claim records kept until the organisation is deleted. Database backups (Time Travel) may keep deleted data for the backup window. | Decide and state in the policy |
| 11 | **Company and brand.** Operating entity, registered address and name on the policy; trademark search for "PRVAiL". | Placeholders. | Open |
| 12 | **Security questionnaire pack.** Be ready for: MFA, encryption, access control, logging, backup and restore, incident response, penetration test. | MFA, hashing and encryption, per-organisation isolation, audit log, runbook exist. No penetration test yet. | Commission a test before large customers |

## Facts you can give counsel and buyers today

Passwords salted and peppered; sessions and one-time tokens hashed; authenticator secrets encrypted; per-organisation data isolation with tests; audit log of
sensitive actions; owner-initiated export and deletion; rate limits; CSP and security headers; CI that runs tests and migration checks.
