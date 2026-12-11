# PRVZIL / PRVAiL — UX audit

**Reviewer's seat:** a comms officer at a Malaysian agency. Uses it every morning on a laptop, sometimes on a phone.
**Scope:** read-only review of `main` (commit `85b2ea3`). No product code was changed.
**Files read:** `README.md`, `ARCHITECTURE.md`, `CHANGELOG.md`, `index.html`, `index.tsx` (8,657 lines), `index.css`, `attention-view.ts`, `clippings-view.ts`, `cases-view.ts`, `r3-view.ts`, `city-map.ts`, `bottom-tabs.ts`, `mobile-nav.ts`, `command-palette.ts`, `composer.ts`, `coverage-insights.ts`, `badges.ts`, `app-a11y.ts`, `topbar.ts`, `modules.ts`, `modules-selector.ts`, `settings-cards.ts`, `measure-guide.ts`, `attention-bridge.ts`, `ai-actions.ts`, `src/screens/*.tsx`, `src/dashboard/GetStarted.tsx`, `src/ui/ModuleTabs.tsx`.

---

## Summary — the ten things to fix first

1. **The risk summary screen cannot be reached.** It lives in `veritas-integrity-view`, which has no menu row, no command-palette entry and no link from anywhere. It is the only place that explains risk flags and lets an owner set the threshold.
2. **The Composer has no approval step.** A draft can be copied and sent with no gate. Approvals exist on a different screen (`Workspace: Campaigns & Tasks`), and nothing connects the two.
3. **A new user lands on `Today`, but the guided tour is on `This week`.** `Today` has no "add your first client" state.
4. **Fused sentiment is offered as a metric and never shown.** No posterior, no interval, no channel split, no explanation of "Bayesian". Client Coverage does not include WhatsApp, so the number cannot be reconciled with the screen.
5. **Risk flags read as findings, not suggestions.** The advisory sentence is in a `title` tooltip only, which a phone cannot show.
6. **Sentiment tags in the feed, WhatsApp and coverage lists are not labelled as AI.** Only the dashboard and audio screens say so.
7. **The phone tab bar has no `Today`.** The morning screen sits behind `More`.
8. **16 screens are hidden from the phone menu**, with one paragraph at the bottom of the drawer as the only notice.
9. **One screen has three names** (sidebar pillar, module tab, screen heading). Example: `Real-Time Feed` / `All news` / `Monitor: Live Malaysia Feed`.
10. **The measurement checklist can never reach 5 of 5.** `snapshots: 0` is hard-coded.

---

## Blocking

### B1. The risk summary screen is unreachable
**Where:** `index.tsx:419-456` (`renderVeritasIntegrityView`), `index.tsx:8017` (view map), `index.tsx:8346-8379` (view containers), `index.tsx:8216-8310` (sidebar), `index.tsx:8634-8645` (palette).
**What is wrong:** `renderRiskSummary` is called only from `renderVeritasIntegrityView`, which draws into `#veritas-integrity-view`. That id has no `.sub-nav-item` row. The command palette builds its list from `.sub-nav-item` rows only, so it cannot find the screen either. Nothing else calls `switchView('veritas-integrity-view')`.
**Why it hurts:** this is the only screen that says "Items the AI thinks may be a scam, impersonation, racial or religious hate, or other harm. They are suggestions for a person to check, not findings", offers the CSV for client reports, and lets an owner set "Show flags at or above [60] %". A comms officer who sees `⚑ Scam · review` on a headline has no path to the explanation or the threshold.
**Fix:** add `{ view: 'veritas-integrity-view', label: 'Risk summary' }` to the `Verify` module in `modules.ts`, and a "Risk summary" row in the sidebar. Add a "See all risk flags" link on the `Today` risk card.

### B2. Drafting and approving are two disconnected screens
**Where:** `index.tsx:3630-3793` (`renderAmplifyComposerView`), `index.tsx:3238-3361` (`renderWorkflowView`), `index.tsx:3770-3780` (result actions).
**What is wrong:** the Composer's result cards offer exactly two actions: `Copy` and `Add to Pitch Board`. There is no "send for approval". The approval form (`Request approval`, with `Approver 1/2/3`) is on `Workspace: Campaigns & Tasks`, and it takes a pasted title and body. `POST /api/draft` already accepts `external: true` and `approverIds` (CHANGELOG 2026-12-04), but no screen calls it.
**Why it hurts:** the product promise is "route drafts through approvals so nothing is released unsigned" (landing page). In practice the fastest path from a draft to a client is `Copy` → paste into WhatsApp. The gate is optional and invisible at the moment of risk.
**Fix:** add `Send for approval` next to `Copy` in each result card. It should call `/api/draft` with `external: true` and the chosen approvers, or `POST /api/approvals` with `variantText(v)`. Show the resulting status ("Waiting on Aisyah") on the card.

### B3. First run lands on a screen with no next step
**Where:** `attention-view.ts` (whole file), `src/dashboard/GetStarted.tsx`, `index.tsx:6605-6612` (`startSteps`), `index.tsx:8410` ("Today is the first screen after sign-in").
**What is wrong:** the first screen after sign-in is `Today`. The one-time tour (`prvail.dash.start.tour`) and the `Get started` checklist are rendered only inside `BriefingDashboard`, which is `This week`. `Today` has no empty state for a workspace with no clients: it shows `0` in "Articles, last 24 hours", "No tagged articles in the last 7 days yet.", and "Nothing urgent — Coverage, pitches and approvals are quiet right now."
**Why it hurts:** a new officer reads "Nothing urgent" as "the product is working and there is no news", not "you have not added a client yet". The first useful action is two screens away and undiscovered.
**Fix:** in `renderAttentionView`, when `me.org` has no clients, replace the grid with one empty state: "Add your first client to start collecting coverage" plus a primary button to `clients-view`. Move the `GetStarted` dialog to the app shell so it opens on whichever screen is first.

### B4. Fused sentiment is offered, never shown, never explained
**Where:** `functions/_lib/intel.js:19` (`fused_sentiment: 'Bayesian fused net sentiment (news + WhatsApp)'`), `functions/_lib/measure.js:29-37, 85-89`, `index.tsx:6100-6299` (Objectives & Report), `index.tsx:5523-5802` (Client Coverage).
**What is wrong:** the metric picker offers "Bayesian fused net sentiment (news + WhatsApp)". The server computes a posterior with a credible interval and a per-channel breakdown (`result.fused`). The screen renders only `o.value` and `n=${o.sampleSize}`. The string "fused" does not appear anywhere in `index.tsx`. Client Coverage, the screen an officer checks, has no WhatsApp data at all (`functions/api/client-coverage.js` has no WhatsApp query), so the fused figure cannot be reconciled with the coverage list beside it.
**Why it hurts:** this is the product's stated differentiator ("Bayesian signal fusion"). As shipped it is a bare number with an unexplained name, and it will not match the coverage screen. An officer who puts it in a client report cannot defend it.
**Fix:** show the posterior with its interval and the channel split ("news 34 · WhatsApp 6"), plus one plain sentence: "Combines news and client WhatsApp messages, weighting each source by how reliable it has been. The range shows how sure the model is." Or remove the metric from the picker until it is shown.

### B5. Risk flags look like findings
**Where:** `index.tsx:907-912` (`riskBadge`), used in the feed (`index.tsx:1241`), WhatsApp (`index.tsx:995`), Facebook/Threads (`index.tsx:1167`).
**What is wrong:** the badge is `<span class="badge badge-error" title="An AI suggestion for a person to review (72% confident). Nothing has been hidden or reported.">⚑ Scam · review</span>`. The advisory sentence exists only in `title`. `title` does not appear on touch, and is unreliable for keyboard and screen-reader users. The badge is styled `badge-error` (red), the same weight as a confirmed problem.
**Why it hurts:** on a phone, `⚑ Scam · review` is all the officer sees. Red plus a category name reads as a finding. The README's central safety claim ("risk flags that are advisory only") is not visible where the flag is.
**Fix:** put the words on screen: `⚑ Scam — AI suggestion, check before acting`, in a neutral or amber style, with the confidence as text. Keep the tooltip for the detail.

---

## High

### H1. Sentiment tags are unlabelled in the places people read most
**Where:** `index.tsx:1241` (feed card), `index.tsx:995` (WhatsApp card), `index.tsx:5556` (`mentionLi` in Client Coverage).
**What is wrong:** each renders `<div class="sentiment-tag sentiment-tag--negative">Negative</div>` with no qualifier. The dashboard says "Tags are AI estimates from headlines" and the audio screen says "Sentiment is an AI estimate", but the feed and coverage lists do not.
**Why it hurts:** the officer's core loop is "read coverage, judge sentiment". The tag is the first thing they see and the easiest thing to trust. Inconsistent labelling teaches them the tag is a fact on some screens and an estimate on others.
**Fix:** add a small `AI estimate` chip beside the first sentiment tag on each list, or a single line above the list: "Sentiment tags are AI estimates from the headline. Check the story."

### H2. The phone tab bar has no `Today`
**Where:** `bottom-tabs.ts:8-13`.
**What is wrong:** `TABS` is `Dashboard` (`dashboard-overview-view`), `Monitor`, `Verify`, `V.Ai`, plus `More`. `attention-view` is not in the bar and is not in `DESKTOP_ONLY`, so it is only in the drawer.
**Why it hurts:** the product's own description is "the morning screen". On a phone the officer's first tap (`Dashboard`) opens the weekly briefing, not the morning list. The most-used screen is the least reachable.
**Fix:** make `Today` the first tab and move `This week` into the `Today` module tabs (it already is: `modules.ts` has `Today` → `What needs attention` / `This week`).

### H3. Sixteen screens vanish on a phone with one small notice
**Where:** `bottom-tabs.ts:19-24` (`DESKTOP_ONLY`), `bottom-tabs.ts:47-48` (`desk-note`), `index.css:1028`.
**What is wrong:** `client-portfolio-view`, `signal-clippings-view`, `nusapulse-map-view`, `nusapulse-insights-view`, `veritas-cases-view`, `aegis-scenario-view`, `amplify-campaign-view`, `amplify-composer-view`, `engage-newsroom-view`, `outreach-pitches-view`, `outreach-contacts-view`, `measure-objectives-view`, `measure-indicators-view`, `workspace-workflow-view`, `team-members-view`, `workspace-feeds-view` are hidden by CSS. The only notice is a paragraph appended to the bottom of the drawer: "Full features are on the desktop: campaigns, composer, newsroom, pitches, the map, sector analysis, reports and team settings."
**Why it hurts:** the list does not match the notice (it omits Clippings, Case Files, All Clients, Objectives, Members). An officer who taps a link to one of these screens from a phone gets the screen anyway, so the rule is not even consistent. And "reports" is hidden, which is the one thing an officer may need to send from a phone.
**Fix:** show a short inline banner on a hidden screen ("This screen is built for a laptop. It works here, but is easier on a desktop."), and add `Objectives & Report` and `Clippings` to the phone menu as read-only.

### H4. One screen, three names
**Where:** `index.tsx:8224-8304` (sidebar), `modules.ts:12-31` (module tabs), screen headings in `index.tsx` and `*.ts`.
**What is wrong:** the same destination is named three ways:

| Sidebar | Module tab | Screen heading |
|---|---|---|
| Real-Time Feed | All news | Monitor: Live Malaysia Feed |
| Clippings | Clippings | Monitor: Clippings |
| Audio Coverage | Audio and video | Monitor: Audio Coverage |
| Claim Check | Claim check | Verify: Claim Check |
| Case Files | Case files | Verify: Case Files |
| 3R Watch | 3R watch | Protect: 3R Watch |
| Composer | Composer | Engage: Composer |
| Campaigns & Tasks | Campaigns and tasks | Workspace: Campaigns & Tasks |
| Objectives & Report | Objectives and report | Measure: Objectives & Report |

**Why it hurts:** an officer who is told "check the case files" has to guess whether that is `Case Files`, `Case files` or `Verify: Case Files`. The colon-prefixed headings (`Monitor:`, `Verify:`, `Protect:`, `Engage:`, `Measure:`, `Workspace:`) are internal pillar names, not words a comms officer uses.
**Fix:** one name per screen, sentence case, no pillar prefix. Put the pillar in the sidebar group only.

### H5. Sidebar group names stop matching their contents
**Where:** `modules.ts:34-50` (`mergeMenu`), `index.tsx:8230` (`Intelligence`), `index.tsx:8277` (`Act & measure`).
**What is wrong:** `mergeMenu` renames the first tab's row to the module name and hides the rest. `Coverage` takes `client-coverage-view` (under the `Dashboard` pillar) and hides `signal-feed-view` and `signal-clippings-view`. So the `Monitor` group is left with Audio Coverage, Image Analysis, Regional Map and Sector Analysis, and no longer contains the feed or clippings. `Verify` appears both as a pillar name and as a module name.
**Why it hurts:** the group label is the officer's mental model. "Monitor" that does not contain the feed is misleading, and a `Coverage` row under `Dashboard` is not where anyone looks for coverage.
**Fix:** move `Coverage` into the `Intelligence` group, or drop the pillar groups and let the modules be the top level.

### H6. The screen where you add a client has no menu entry
**Where:** `index.tsx:715` (`renderClientsView`), `index.tsx:8227` (`All Clients` → `client-portfolio-view`), `index.tsx:8156` (`Manage Clients` in the switcher).
**What is wrong:** the sidebar's `All Clients` opens the read-only portfolio. The screen that adds, edits, archives and restricts clients (`clients-view`) is reachable only from the header client switcher → `Manage Clients`, or a dashboard CTA.
**Why it hurts:** "All Clients" is the obvious label for client management. An officer who needs to add a client on day two will open the portfolio, find no add button, and stop.
**Fix:** add `Add client` to the `All Clients` header, and add a `Clients` row under `Workspace`.

### H7. The measurement checklist can never be completed
**Where:** `index.tsx:6156` (`measureSteps({ ..., snapshots: 0 })`), `measure-guide.ts:33-40`.
**What is wrong:** the fifth step is "Save a dated snapshot — Keep a record you can show later, and have an owner approve it." It is passed `snapshots: 0` unconditionally, so `done` is always false. The header reads "Your measurement checklist (4 of 5)" forever.
**Why it hurts:** a checklist that cannot be finished is worse than no checklist. It teaches the officer that the product's own guidance is broken, on the screen that is meant to build trust in the numbers.
**Fix:** pass the real snapshot count from `/api/snapshots`, or remove the step until snapshots are wired.

### H8. Two different numbers are both called "Risk flags"
**Where:** `attention-view.ts:168-176` (`Risk flags` card), `index.tsx:915-960` (`Risk summary`), `functions/api/attention.js:109`.
**What is wrong:** `Today` counts `items.filter(i => i.kind === 'risk')` from `/api/attention`, which returns only high-confidence risk flags on news. The `Risk summary` counts all kinds (news, social, WhatsApp, Facebook, Threads) over 7/30/90 days. Both are labelled "Risk flags" / "Risk signals".
**Why it hurts:** the officer sees `3` on `Today` and `11` on the summary and cannot tell which is right. Numbers that disagree erode trust in every other number.
**Fix:** label the `Today` card "Risk flags on news, last 24 hours" and link it to the summary with the same period.

### H9. Net sentiment, points and arrows are never defined where they are used
**Where:** `index.tsx:5570-5576` (coverage KPI), `coverage-insights.ts:26-30` (`pointsText`), `index.tsx:7186` (the only definition, on the Regional Map screen).
**What is wrong:** the KPI shows `Net sentiment +12` with the sub-line `34 tagged mentions`. "What changed" says `▲ 8 points on the period before`. Nothing on the screen says net sentiment is positive minus negative as a share of tagged articles, that the scale is −100 to +100, or what a "point" is.
**Why it hurts:** a comms officer cannot put `+12` in a client email without knowing the scale. "Points" is analyst language.
**Fix:** add one line under the KPI: "Net sentiment = positive minus negative, as a share of tagged articles. Range −100 to +100." Change "8 points" to "8 points (out of 100)".

### H10. The report buttons change the numbers on screen
**Where:** `index.tsx:5570` (`Weekly report`, `Monthly report`), `index.tsx:5796-5803` (`autoCoveragePdf`).
**What is wrong:** clicking `Weekly report` sets `coverageDays = 7`, re-renders the screen, then auto-clicks `Export PDF`. The KPI cards, charts and mention list silently switch from, say, 30 days to 7 days.
**Why it hurts:** the officer looks away to the download, comes back, and the screen shows different numbers with no explanation. It also breaks the "what I see is what I export" expectation.
**Fix:** label the buttons `Weekly report (PDF)` and `Monthly report (PDF)`, and either keep the screen period or show a clear "Showing last 7 days for this report" banner.

### H11. Jargon a Malaysian comms officer would not know
**Where:** `functions/_lib/intel.js:19`, `index.tsx:5570-5576`, `src/screens/Methodology.tsx`, `attention-view.ts:172`, `topbar.ts:36`.
**What is wrong, with the real strings:**
- `Bayesian fused net sentiment (news + WhatsApp)` — "Bayesian" and "fused" are unexplained.
- `Net sentiment`, `Share of voice` — standard in PR measurement, but not defined on the screen that shows them.
- `Out-takes` (Methodology) — AMEC term, not everyday English.
- `3R issues naming a client` (`Today`), `3R: 3` (header badge) — "3R" is only expanded on the 3R Watch screen ("Race, Religion and Royalty").
- `AMEC Barcelona Principles V4.0`, `SMARTER` — explained on Methodology, but used earlier in the flow.
- `ONSA` — in the README and code comments, not on screen. Fine.
**Why it hurts:** the officer has to learn the product's vocabulary before they can read the morning screen. "3R" is the worst case: it is a Malaysian policy shorthand, but not every in-house officer knows it, and it is used as a bare number in the header.
**Fix:** add a glossary link beside each term, and expand `3R` on `Today` ("3R (race, religion, royalty) issues"). Replace "Bayesian fused" with "Combined sentiment (news + WhatsApp)" and explain the method in a details block.

---

## Medium

### M1. Client Coverage is too dense for one screen
**Where:** `index.tsx:5560-5620`.
**What is wrong:** one screen carries: watchlist form, "What changed" insights, a social buzz card with two buttons, four KPI cards, three charts, top sources, a mention list with filters, a search-terms table, a history block and an archive trend. On a laptop that is four or five screens of scroll; on a phone it is very long.
**Why it hurts:** the officer's question is "what happened to this client?" The answer is at the top, but the page does not stop there. The social buzz card in particular sits between the insight and the numbers.
**Fix:** collapse `Social buzz, worldwide` and `Search terms` by default (search terms already is a `<details>`), and move the archive trend to the bottom.

### M2. The client switcher does not scale
**Where:** `index.tsx:8133-8160`.
**What is wrong:** a flat `<ul>` of every client, no search, no "All clients" option, no grouping. Plans allow 25 (Pro) and 100 (Business) clients.
**Why it hurts:** an agency officer with 40 clients scrolls a dropdown in the header every time they switch. This is the most repeated action in the product.
**Fix:** add a filter input at the top of the dropdown, and an `All clients` row that opens the portfolio.

### M3. The command palette promises actions and offers navigation
**Where:** `command-palette.ts:41` (placeholder), `index.tsx:8634-8645` (commands).
**What is wrong:** the placeholder is `Jump to a module, client or action`. The list contains sidebar rows (`Go to`), clients (`Switch to …`) and `Toggle light or dark theme`. There are no actions.
**Why it hurts:** an officer types "export" or "new clipping", gets `No match. Try a module or client name.`, and stops using the palette.
**Fix:** add the actions the product already has: `Export PDF`, `New clipping`, `Draft a statement`, `Check a claim`, `Add client`.

### M4. "Full takeout" is jargon, and it is shown to people who cannot use it
**Where:** `topbar.ts:6-10, 55-66`.
**What is wrong:** a header button labelled `Full takeout` with the tooltip "Download everything your organisation owns as one file (owners only)". For a member or viewer, clicking it replaces the label with `Owners only`.
**Why it hurts:** "takeout" is not a word a Malaysian comms officer uses for a data export. A member sees a button that fails, which reads as a permissions bug.
**Fix:** hide the button for non-owners. Rename it `Download all data`.

### M5. The service status indicator is colour-only
**Where:** `topbar.ts:7-20`, `index.css` (`.tb-status`).
**What is wrong:** a dot with `data-state` of `ok` / `warn` / `bad`, an `aria-label` and a `title`. There is no visible text or shape difference.
**Why it hurts:** colour-blind users, and anyone glancing at a laptop in bright light, cannot read it. It is also the only signal that news collection has stopped.
**Fix:** add a short visible label on wide screens ("Live", "Degraded", "Down") and a shape change (filled / half / ring).

### M6. The risk threshold is an unexplained percentage
**Where:** `index.tsx:930-940`.
**What is wrong:** `Show flags at or above [60] %` with no statement of what the percentage measures, and it is owner-only. It sits on the unreachable screen (B1).
**Why it hurts:** an owner who finds it cannot judge whether 60 is strict or loose. Lowering it silently adds flags across every channel.
**Fix:** "Show flags the AI is at least [60] % confident about. Lower it to see more, less certain flags." Add a live count of how many flags the current value shows.

### M7. The landing page contradicts its own coverage table
**Where:** `index.html` hero subheadline vs the `#trust` coverage table.
**What is wrong:** the hero says "We capture Malaysian news in four languages every five minutes alongside your clients' direct conversations on WhatsApp, Facebook Pages, Threads, and Telegram." The coverage table lists "Facebook Page mentions" and "Threads mentions" under **Coming Soon**, and the note says "Anything under *Coming soon* is being built and is not monitored today."
**Why it hurts:** a procurement reviewer or a client will find this in five minutes. It undermines the "clear about what it knows, and what it doesn't" section that sits directly below it.
**Fix:** change the hero to name only what is live (news, WhatsApp, Telegram), and move Facebook and Threads to a "coming soon" clause.

### M8. The landing page names AI vendors; the product rule says not to
**Where:** `index.html` (`Built on` row: "Cloudflare for hosting and storage, with Claude, Qwen, DeepSeek, Meta and Google models"), `ARCHITECTURE.md` §3.10 ("no screen and no browser response names which AI does what").
**What is wrong:** the public page names five model providers while the app deliberately hides them ("Reviewer A", "Reviewer B").
**Why it hurts:** two different stories about the same system. A reviewer who notices will ask which one is true.
**Fix:** decide the policy. If vendor disclosure is wanted for procurement, say so in the architecture note and keep the app's reviewer labels; if not, remove the vendor list from the landing page.

### M9. Language names are inconsistent
**Where:** `src/screens/NewsSources.tsx:56` (`Malay`), `composer.ts:6` (`Bahasa Malaysia`), `index.tsx:1341` (`EN, BM, 中文, தமிழ்`), `clippings-view.ts:5` (`Bahasa Malaysia`).
**What is wrong:** the same language is `Malay`, `Bahasa Malaysia` and `BM` in three places.
**Why it hurts:** small, but it is the kind of inconsistency that makes a Malaysian user suspect the product was not written for them.
**Fix:** use `Bahasa Malaysia (BM)` everywhere, and `English`, `中文`, `தமிழ்`.

### M10. The weather pill looks like a dismiss button
**Where:** `index.tsx:1352-1356, 1400`.
**What is wrong:** the pill reads `Exclude Weather/Alerts ×` when routine items are hidden, and `Weather/Alerts shown` when they are not. The `×` implies "dismiss this notice", but it toggles a filter.
**Why it hurts:** an officer taps `×` to get rid of the pill and instead turns weather bulletins back on.
**Fix:** use a checkbox-style control: `Hide weather and alerts` with a tick, and keep the state visible.

### M11. A disabled control explains itself only in a tooltip
**Where:** `index.tsx:1391-1394` (`Direct Client Mentions`).
**What is wrong:** the button is disabled when no client is selected, with `title = 'Choose a client first'`. Disabled buttons do not fire `title` on touch, and are skipped by keyboard focus.
**Why it hurts:** a phone user sees a greyed-out `Direct Client Mentions` and no reason.
**Fix:** keep the button enabled and, on click, show "Choose a client in the header first" with a link to the switcher.

### M12. "Weekly report" opens a dashboard, not a report
**Where:** `attention-view.ts:246-252` (Quick actions).
**What is wrong:** the four quick actions are `Weekly report` → `dashboard-overview-view`, `Draft a statement` → `amplify-composer-view`, `Check a claim` → `veritas-claim-view`, `All clients` → `client-portfolio-view`.
**Why it hurts:** three of the four labels match their destination. `Weekly report` does not: it opens the weekly briefing, and the actual weekly report is a PDF built on Client Coverage.
**Fix:** rename it `This week's briefing`, or send it to Client Coverage and trigger the weekly PDF.

---

## Low

### L1. Important meaning lives in `title` tooltips
**Where:** `index.tsx:911` (risk badge), `index.tsx:5973` (`Looks right`), `topbar.ts:36` (3R badge), `index.tsx:7338` (claim hash).
**What is wrong:** the explanatory sentence is a `title` attribute. Touch devices do not show it; keyboard users see it only on hover.
**Why it hurts:** the safety copy is unavailable to exactly the users who need it most (phone, keyboard, screen reader).
**Fix:** move the sentence into visible text or an `aria-describedby` target with a visible info icon.

### L2. Bottom-tab labels are 11px
**Where:** `index.css:5823` (`font-size: 0.7rem`).
**What is wrong:** the five tab labels are 0.7rem (about 11px), below the 12px comfort floor, on the most-used control on a phone.
**Why it hurts:** harder to read outdoors, which is where an officer checks a phone.
**Fix:** 0.75–0.8rem, and keep the 52px tab height.

### L3. "Current Client" breaks the sentence-case rule
**Where:** `index.tsx:8154`.
**What is wrong:** the switcher label is `Current Client`; the rest of the app uses sentence case (`Current client`).
**Why it hurts:** small, but it is the label the officer reads most often.
**Fix:** `Current client`.

### L4. The clippings search box shows query syntax
**Where:** `clippings-view.ts:52` (`placeholder="Search: a b, a OR b, \"a phrase\", -word"`).
**What is wrong:** the placeholder teaches boolean syntax before the user has searched once.
**Why it hurts:** it reads as a requirement, not an option.
**Fix:** placeholder `Search clippings`, with the syntax in a `?` hint beside it.

### L5. `badges.ts` imports the same module twice
**Where:** `badges.ts:1` and `badges.ts:7` (`import { escapeHtml as esc } from './escape';`).
**What is wrong:** a duplicate import. It builds today, but it is a sign the file was edited in a hurry and it will fail a stricter lint rule.
**Why it hurts:** not the user directly; it is a maintenance risk in the file that defines the trust badges.
**Fix:** delete the second import.

### L6. The "Last 7d" pill looks like a control and is not one
**Where:** `bottom-tabs.ts:68` (`pill('Last 7d', null)`), `index.css:5819` (`span.mobile-strip__pill`).
**What is wrong:** it is a `<span>` styled like the two buttons beside it (`Social buzz`, `Export`).
**Why it hurts:** a phone user taps it and nothing happens.
**Fix:** make it a label ("Last 7 days") in plain text, or make it open the period selector.

### L7. "New coverage" reloads whatever screen is open
**Where:** `topbar.ts:53`.
**What is wrong:** the pill's click handler re-clicks `.sub-nav-item.active, .nav-item.active`. On `Today` it reloads `Today`, not the feed that has the new story.
**Why it hurts:** the officer taps "New coverage" and does not see the new coverage.
**Fix:** send it to `signal-feed-view` with the newest story selected.

### L8. "V.Ai" is never explained
**Where:** `bottom-tabs.ts:12`, `src/screens/Assistant.tsx:70`.
**What is wrong:** the tab and screen are called `V.Ai`; nothing says what it stands for or that it is the assistant.
**Why it hurts:** a new officer does not know it is a chat assistant, and may not tap it.
**Fix:** `Ask V.Ai` in the tab, with the screen subtitle already present ("Ask about your coverage…").

---

## What I could not judge from code alone

These need a running build. I did not start one, so I make no claim about them:

1. **Real contrast ratios.** `--text-secondary: #475569` on `#ffffff` is about 7.5:1 and fine, but the app's focus ring is `box-shadow: 0 0 0 4px color-mix(in srgb, var(--app-accent) 28%, transparent)` with `outline: none` (`index.css:3628`). Check the ring against every surface, especially the 28% tint on `--surface-light`.
2. **Whether the `Today` screen is actually first after sign-in** for a brand-new trial account, and what it shows with zero clients. The code comment says it is; I did not run it.
3. **Whether `veritas-integrity-view` is reachable by any route I missed** (a deep link, a saved view, an email link). I found none.
4. **Chart legibility.** The sentiment ring, sparklines and the coverage charts are SVG built in code; I cannot judge label overlap, axis ticks or colour contrast without rendering them.
5. **The 3D city map** (`city-map.ts`). It has a WebGL fallback and `cooperativeGestures`, but I cannot judge the fly-to animation, the popup placement or the phone experience.
6. **PDF output.** `report-briefing.ts` and `report-layout.ts` build the report; I did not generate one, so I cannot judge page breaks, the contents list or how the "AI estimate" labels survive export.
7. **Screen-reader order** on the feed inspector, the command palette and the module tabs. The markup looks reasonable (`role="dialog"`, `aria-activedescendant`, `aria-selected`), but only a real screen reader confirms it.
8. **Whether the 44px touch targets actually apply.** The rule is `@media (pointer: coarse)` (`index.css:5751`), so a touch laptop gets them and a narrow desktop window does not. Check on a real phone.
9. **Loading and error states under slow networks.** Skeletons exist for Client Coverage and the dashboard; the feed, clippings and cases show plain "Loading…" text.
10. **The `Today` AI briefing** when the model is slow or down. The code replaces the card with "The briefing is not available right now." plus the raw error message; check that the message is readable.

---

*Review only. No product code was changed. Branch: `ux-audit`. No pull request opened.*
