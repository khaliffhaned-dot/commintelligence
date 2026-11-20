# Trial launch: checklist and invitation

## Before you send anything

Checked on 20 Nov 2026: https://peranti.app is up and `/api/v1/health` reports database, schema, AI, search, storage, cache and MFA all OK. The last full test run passed (571 tests).

Do these yourself, they need your accounts:

1. **Rotate `CRON_SECRET`.** It was pasted into a chat earlier. Make a new value in Cloudflare Pages > Settings > Variables and Secrets, then redeploy.
2. **Confirm the latest deploy is green** in Cloudflare Pages (the repo is private, so this was never confirmed).
3. **Set the sender.** Send the invitation from hello@peranti.app. For the app's own emails (verification, password reset) set `EMAIL_FROM` to the same address and add the `EMAIL` send binding in Cloudflare Pages. That needs peranti.app onboarded to Cloudflare Email Service and the Workers Paid plan. Until then the app shows a copyable link instead of sending.
4. **Make one trial link and use it yourself** in a private window: sign up, verify the email, add a client, run a scan, export a PDF. If the verification email does not arrive, fix that first.
5. **Check the legal pages are final:** the footer notice, `/responsible-ai.html`, Terms and Privacy.

## How to make the links

Sign in as site admin, open Trials, and create links (up to 20 at a time).

- A link works once, is valid for 14 days, and starts a 3-day trial by default (1 to 30 days allowed).
- The link is shown once only. Copy it straight into the message.
- One link per person. Use the label to note who it is for.
- Trial limits per organisation: 10 clients, 50 claim checks, 300 AI requests, 30 detections, 60 drafts, 15 audio clips. Social buzz is capped at 5 lookups a day.

## Email

**Subject:** Your PRVAIL trial is ready

Hi {first name},

Thank you for agreeing to try PRVAIL, a media monitoring and PR platform built for Malaysian communications teams.

Your private trial link is below. It works once and opens a {days}-day trial.

{trial link}

Please use it within 14 days.

Things worth trying first:
- Add one of your clients and see their news and social coverage in one place.
- Open Engage to draft a pitch or a statement in your client's voice.
- Export a coverage report as a PDF.

A few honest notes:
- This is a trial version. Registration and approvals with the relevant Malaysian authorities are in progress and not yet complete.
- AI results, including sentiment, are estimates and can be wrong. They are not legal, financial or forensic advice. Please check anything important before it goes to a client.
- Trial accounts have daily and total usage limits.

I would value your honest feedback: what was useful, what was confusing, what was missing. Reply to this email (hello@peranti.app) any time.

Thank you,
{your name}
Quantum Communications
hello@peranti.app

## Short version (WhatsApp)

Hi {first name}, I would like you to try PRVAIL, our media monitoring and PR platform. Here is your private trial link ({days} days, works once): {trial link}

It is a trial version, and AI results are estimates, so please double-check anything important. Tell me what works and what does not, or write to hello@peranti.app. Thank you!

## After they sign up

- Trials tab shows each link as unused, active, ended or link expired.
- You can extend a trial or turn it into a permanent account from the same tab.
- Ask each person for feedback on day 2, before the trial ends.
