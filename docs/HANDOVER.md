# PRVAiL handover (20 Nov 2026)

State: everything is committed and pushed (`0488023`), 609 tests pass, https://peranti.app reports healthy (database, schema, AI, search, storage, cache, MFA).

## Done recently
- **Enterprise tools:** command palette (Ctrl+K), installable app, sortable tables with a total row and scope badge (Sector Analysis), All Clients overview, AMEC approvals, voice typing (own transcription), logo auto-detect, FAQ, dark landing page with live background.
- **Media:** audio and video coverage with on-screen text and logos, video playback, Stream upload for large videos (on once the Stream secrets are set).
- **Fixes:** Client Coverage crash on long client names; reads retry once after a server error; image checks start on upload and no longer wait on a long checklist.

## Before inviting trial users
1. Rotate `CRON_SECRET` (it was pasted in a chat).
2. Confirm the latest Cloudflare Pages deploy is green.
3. Sender is `noreply@hello.peranti.app` (the onboarded sending domain): `EMAIL_FROM` plus the `EMAIL` send binding (needs the domain onboarded and the Workers Paid plan). Until then, verification emails are not sent.
4. Test one trial link yourself from a private window.
5. Trial links 1 to 12 are in production, unused. Messages are in the chat history; copy text is in `docs/TRIAL-INVITATION.md` and `docs/COPYWRITING.md`.

## Known gaps
- **Not verified on a real device:** install prompt, voice typing, Stream upload and playback, logo detection on real sites, image review speed.
- **Retention:** news headlines are kept indefinitely unless `RETENTION_ITEMS_DAYS` is set; clips, reports and tags have no automatic expiry. The 14-day social-post window is not enforced in code I found.
- **Data residency and zero-retention terms** with Cloudflare and the social data provider are unconfirmed. The notice says processing may be outside Malaysia.
- **Video length:** sound extraction in the browser limits a clip to about 4 minutes, even with Stream.
- **Enterprise polish still to do:** saved views and alerts, and the same sort / total row / scope badge on every analysis table.
- Clips deleted from the app are removed from storage; the original Stream video is removed too.

## Useful commands
- `npm run verify`: migrations check, types and all tests.
- `npm run build:registry`, `npm run docs:api`, `npm run build:md`: regenerate route registry, API docs and the markdown mirror after changes.
- Migrations are applied to production by hand through the D1 console and recorded in `d1_migrations` (latest: `0036_audio_stream_uid`).
