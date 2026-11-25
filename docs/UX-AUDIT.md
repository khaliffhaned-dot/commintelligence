# UX audit of all modules (25 screens), 25 Nov 2026

## How it was done, and its limits

- **Code scan** of every screen's renderer and its handlers in `index.tsx` for: loading state, empty state, error state (does it say why), user text shown without escaping, and form labels.
- **Live pass in a browser** over all 25 screens signed in as a mocked owner, first with empty replies from the server, then with a complete dashboard reply. This shows whether each screen renders, shows a readable error, or crashes.
- **Not done:** no test with real production data, no screen-reader or keyboard-only walk-through, no phone-width review, no timing or usability test with real users. Findings about "ease" and "engagement" below are judgements from the code and the screens, not measured.

## What was found, and fixed in this change

| # | Finding | Where | Fix |
|---|---|---|---|
| 1 | **One error anywhere broke every screen.** The app-wide error handler replaced the whole main area, deleting every other screen's container, so navigation silently failed until a reload. It also printed the error text into the page unescaped. | `renderErrorBoundary` | It now shows the problem on the open screen only, with the text escaped and a Reload button. Verified: all 25 screens stay reachable. |
| 2 | **Vague AI failures.** Content ideas, Narrative Integrity, Scenario Planner, Campaign Builder, Prep Lab said "Could not ..." and hid the reason (a usage limit, a connection problem). | six catch blocks | New `aiFailure()` helper: what failed, the reason the service gave, and what to do next. |
| 3 | **Scenario Planner showed the user's own title unescaped.** | `handleScenarioPlanGeneration` | Escaped. |
| 4 | **Seven screens crashed on an empty or partial server reply** (Regional Map, Sector Analysis, Pitch Board, Media List, Objectives, Outcomes and Impact, Members). | loaders | Lists default to empty; incomplete replies show "came back incomplete, try again". |
| 5 | **New teams had no guidance.** An empty dashboard gave no next step. | dashboard | A three-step "Get started" checklist (add a client, pull news, set an objective) with ticks; hides itself when done or dismissed. |
| 6 | The "No coverage collected yet" notice broke its words onto separate lines. | dashboard | One paragraph. |

## Result of the live pass (after the fixes)

25 of 25 screens load without a crash. With empty server replies, 17 render normally and 8 show a readable "could not load" message (Dashboard, Real-Time Feed, Narrative Integrity, Reputation Monitor, Pitch Board, Objectives, Outcomes and Impact, Members), which is the intended behaviour for bad data.

## Added afterwards (25 Nov 2026)

| Item | What was done |
|---|---|
| In-app alert | The dashboard shows a banner when today's tagged coverage is at least half negative, or 15 points more negative than the days before (needs 10 tagged articles today). It is a rule, says so, and can be dismissed for the day. The backend already had a `sentiment.alert` webhook event for sending alerts out of the app; email and WhatsApp alerts do not exist. |
| Map click | Choosing a circle lists that region's latest stored headlines (up to 4, from the regions service) under the map. It does not filter the rest of the dashboard. |
| Examples | Claim Check, Narrative Integrity and Entity Search have "Try an example" chips with made-up text. |
| Shortcuts | `?` opens a shortcut list, `g` then `d`, `c`, `f`, `m`, `p` or `o` jumps to a screen, `[` collapses the menu. They are ignored while typing. There is also a footer link. |
| Phone layout | 375px pass over all 25 screens: no screen makes the page scroll sideways, and two wide tables scroll inside their cards. **Bug found and fixed:** the menu button's icon had zero width on phones, so the drawer had no visible button. |
| Dialogs | **Bug found and fixed:** a framework class turned every dialog (including the "Are you sure?" prompts) into a full-height panel stuck to the left edge. They are centred again. |

## Still open

1. **Email or WhatsApp alerts** (only the webhook exists).
2. **Region filter for the whole dashboard** (today only the region's headlines are listed).
3. **A manual keyboard and screen-reader pass.** Shortcuts and focus handling were checked in code and in a browser, not with assistive technology.
4. **Platform risks from the earlier security audit** (silent cron failure, rate-limit race): see `.warroom/findings.json`.
