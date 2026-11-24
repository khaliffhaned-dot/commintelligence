# PRVAiL UX strategy (draft for review, 24 Nov 2026)

Everything marked **[assumption]** has no evidence behind it yet. Everything else is read from the product or from what you have told me. No customer interviews have been run, so the first job below is to run some.

## 1. Frame

**Who it is for.** Malaysian communications teams: agency account teams (several clients each) and in-house corporate-affairs or public-sector teams (one brand, high scrutiny).

**The business outcome.** Paying organisations that stay. Checked in the database on 24 Nov: 3 trial organisations have signed up. 2 of the 3 added a client (67%); 1 signed up and did nothing else. Links 1 to 4 were still unused when last checked.

**Product outcome to pursue (one only).** *More trial organisations reach their first useful result within their first session.* A "first useful result" is a client added and a coverage view or report they would show someone. Learning goal first, performance goal later: **discover what stops a trial user reaching that result.**

**Who could be harmed.** People named in coverage (sentiment labels can be wrong), clients who rely on an AI estimate, and organisations whose sensitive client lists are stored. Mitigations already in the product: estimates are labelled, sources are linked, roles and per-client access exist, social posts expire.

## 2. Jobs to be done

| Job | Moment | What "done" feels like |
|---|---|---|
| Know what the media is saying about my client **before the client calls me** | Start of day, or after an incident | I can answer in one sentence, with links |
| Prove to a client or board that **our work achieved something** | Report time, renewal time | A report I trust, with no made-up money values |
| Respond **fast and safely** when coverage turns | A negative story breaks | I have facts, a draft and someone to approve it |
| Run **many clients** without losing track | Weekly | I see which one needs me now |
| Get a **second opinion on a claim or image** | Before I quote or post something | I know what is firm and what is a guess |

Emotional job: *not being caught off guard.* Social job: *being the person who always has the numbers.*

## 3. Opportunity tree (customer words, not features)

Outcome: **trial users reach a useful result in one session.**

1. **"I don't know where to start."**
   - Adding a client asks too much before it shows value → *auto-detected name, industry and logo from the website (built)*
   - Empty screens give no next step → each empty state needs one action
2. **"I can't tell if I can trust the numbers."**
   - AI estimates are everywhere → *labelled, sources linked (built)*
   - Sentiment may be wrong for my language → *needs a quick "correct this tag" path (exists in part: tag review)*
3. **"I need it in the tools I already use."**
   - Alerts reach me where I am → *email now works; WhatsApp does not yet*
   - Reports I can send → *PDF export (built)*
4. **"My team and my client need different views."**
   - Per-client access (built), shared dashboards **[assumption: the biggest enterprise gap]**

Pick **branch 1** first. It sits directly under the outcome and can be tested in days.

## 4. Competitive position

| | Meltwater / Cision / Brandwatch / Zanroo | PRVAiL |
|---|---|---|
| Coverage | Broad, global, social-heavy | Malaysian news in four languages, social on demand, audio/video clips you add |
| Measurement | Often AVEs and impressions | AMEC-structured, **no AVEs**, objectives and evidence chain |
| Trust | Black-box scores | Estimates labelled, every number links to its source |
| Price and entry | Annual contracts, sales calls | Free tier, invite trials |
| Gaps | Little Malaysia-specific depth | No 24/7 alert delivery, no publishing, no CRM links yet |

**Position (an innovative slice, not a copy):** *the trustworthy, Malaysia-first measurement and monitoring workspace.* Do not chase their breadth. Compete on honesty, local languages and measurement that survives a sceptical client. The JTBD competitor to beat is **a spreadsheet plus Google Alerts plus WhatsApp**, so switching costs are low and onboarding speed decides.

**Switching forces.** Push: manual monitoring, unverifiable reports. Pull: one workspace, honest measurement. Anxiety: "will it miss coverage? is my data safe?" Habit: current tools and routines. So the biggest lever is lowering anxiety: show coverage honestly (what is and is not covered, already on the landing page) and make data export and deletion obvious.

## 5. Metrics

**North Star: weekly active client workspaces that viewed coverage or exported a report.** It measures value delivered, can be influenced by the team, and leads retention.

HEART, choosing two categories only:
- **Adoption:** share of trial organisations that add a client in session 1; share that reach a coverage view.
- **Task success:** time from sign-up to first coverage view; share of coverage views that end in a PDF or a pitch.
- Watch, do not optimise: **Happiness** (one question after the first report: "Would you send this to your client?"), and **harm indicators**: number of tag corrections, support messages about wrong sentiment.

Instrument first (the cheapest data you can have now): sign-up, client added, coverage viewed, report exported, voice or plain-language search used. Checked: the app already records AI requests, claim checks, image checks, drafts, news pulls, snapshots and audit-log actions (sign-up, client created, trial started, audio, voice). **Not recorded:** a coverage view, a report export (the PDF is built in the browser), plain-language search and the sign-up steps before the account exists.

## 6. Riskiest assumptions and the smallest tests

| # | Assumption | Type | Test (decide success before running) |
|---|---|---|---|
| 1 | A new user can reach a useful result in under 10 minutes without help | Usability | Watch 5 trial users do it live. **Success: 4 of 5 reach a coverage view unaided** |
| 2 | Malaysian comms teams trust AI sentiment enough to use it, if labelled | Desirability | Show 8 users a real report; ask "would you send this?" **Success: 6 of 8 say yes, or name the one change that makes it yes** |
| 3 | Alerts matter more than another analysis feature | Desirability | Ask each trial user the one question "What would make you open PRVAiL tomorrow?" **Success: alerts named by at least 4 of 10** |
| 4 | WhatsApp is the channel, not email | Viability | Same question, ask which channel. Decide before building delivery |
| 5 | Plain-language search gets used | Desirability | Count uses in the first week for the 4 invited users |
| 6 | A mistaken sentiment label could embarrass a user | Ethical | Pre-mortem: list how a wrong "Negative" reaches a client; check that the tag-correction path is easy to find |

## 7. Responsibility check

- **Harm:** estimates must never read as facts. Keep the "AI estimate" labels and the Claim Check "Unverified" default.
- **Access:** four languages is a strength. Test the app on a low-end phone and slow data; the first screen should work without the large map and chart libraries.
- **Sustainability:** unlimited free social lookups cost real credits. Keep the daily trial limits and show users when they are used.
- **Exclusion audit to run:** keyboard-only use, screen readers on the new sort headers and command palette, Tamil and Chinese text in exported PDFs.

## 8. Next 30 days

1. Run assumption test 1 with the first 4 trial users (watch, do not help).
2. Add the five instrumentation events above; review weekly.
3. Ask questions 3 and 4 in every trial feedback message.
4. Decide alert delivery vs. other work from the answers, not from the competitor list.
5. Re-run the contrast scan after every design change (it found 262 problems in one pass this week).
