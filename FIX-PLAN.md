# Fix plan — the five blocking findings

**Source:** `UX-AUDIT.md`, section "Blocking" (B1–B5). Branch `ux-audit`, based on `main` (`85b2ea3`).
**Status:** plan only. No product code was changed.

**Order:** safety first, then reachability, then first run, then the metric. Each step is small enough to ship alone. Step 1 and step 2 remove the two ways a draft or a risk flag can mislead a client. Step 3 makes the fix from step 2 findable. Step 5 is the largest and can be closed by removing the metric instead of building the chart.

---

## Step 1 — B2: add "Send for approval" to the Composer

**Why first:** the product promises that nothing goes out unsigned, but `Copy` is the fastest path from a draft to a client. The server already supports the gate.

**Files:**
- `index.tsx` — `renderAmplifyComposerView` (3630–3793); result actions (3770–3780); reuse `memberOpts()` (3313) for the approver list.
- `functions/api/draft.js` — no change needed. It already accepts `external: true` and `approverIds` (lines 21–24, 78–83, 116–129).
- `functions/api/approvals.js` — no change needed. Use only if the Composer posts an existing draft instead of a new one.

**Change:**
1. Add `Send for approval` beside `Copy` on each result card.
2. On click, ask for one to three approvers (same control as `Approver 1/2/3`).
3. Post to `/api/draft` with `external: true`, `approverIds`, and the card's variant text.
4. Replace the card's actions with the status: `Waiting on Aisyah`, plus a link to `workspace-workflow-view`.

**Done when:** a draft made in the Composer can reach `Workspace: Campaigns & Tasks` as a pending approval, and the card shows who it waits on.

---

## Step 2 — B5: make the risk badge say it is a suggestion

**Status: DONE (2026-12-11)**

**Why second:** it is a copy and style change in one function, and it removes the "red badge reads as a finding" problem on every list at once.

**Files:**
- `index.tsx` — `riskBadge` (907–912); call sites in the feed (1241), WhatsApp (995), Facebook/Threads (1167).
- `index.css` — the `badge-error` style used by the badge.

**Change:**
1. Put the advisory words on screen: `⚑ Scam — AI suggestion, check before acting`.
2. Show the confidence as text, not only in `title`.
3. Use a neutral or amber badge style, not `badge-error`.
4. Keep the tooltip for the longer sentence.

**Done when:** the badge is readable and correctly cautious on a phone, with no hover.

---

## Step 3 — B1: make the risk summary reachable

**Status: DONE (2026-12-11)**

**Why third:** it unlocks the explanation and the threshold behind the badge from step 2. It is a menu and link change, no new screen.

**Files:**
- `modules.ts` — add `{ view: 'veritas-integrity-view', label: 'Risk summary' }` to the `Verify` module.
- `index.tsx` — sidebar rows (8216–8310); view map (8017); view containers (8346–8379).
- `attention-view.ts` — the `Risk flags` card (168–176): add a `See all risk flags` link.
- `command-palette.ts` — no change needed. The palette reads `.sub-nav-item` rows, so the new sidebar row appears there automatically.

**Change:**
1. Add the module tab and the sidebar row.
2. Add the link on the `Today` card.
3. Check that the screen opens from the sidebar, the palette and the card.

**Done when:** `Risk summary` is one click from `Today`, and the threshold control can be found without knowing the view id.

---

## Step 4 — B3: give first run a next step

**Why fourth:** it needs the client screen to be reachable, and it is the first thing a new officer sees.

**Files:**
- `attention-view.ts` — `renderAttentionView` (whole file).
- `src/dashboard/GetStarted.tsx` — the checklist dialog.
- `index.tsx` — `startSteps` (6605–6612); the "Today is the first screen after sign-in" shell code (8410).

**Change:**
1. When `me.org` has no clients, replace the `Today` grid with one empty state: `Add your first client to start collecting coverage`, plus a primary button to `clients-view`.
2. Move the `GetStarted` dialog to the app shell so it opens on whichever screen is first.
3. Keep the tour on `This week`, but do not depend on it for the first action.

**Done when:** a workspace with zero clients shows the add-client state on `Today`, not `Nothing urgent`.

---

## Step 5 — B4: show the fused sentiment, or remove it

**Why last:** it is the only step that needs a decision and new UI. It can be closed in one line by removing the metric.

**Files:**
- `functions/_lib/intel.js` — metric label (19).
- `functions/_lib/measure.js` — `fused` posterior and interval (29–37, 85–89).
- `index.tsx` — Objectives & Report (6100–6299); Client Coverage (5523–5802).
- `functions/api/client-coverage.js` — no WhatsApp query today; needed only if the coverage screen must reconcile with the fused number.

**Change (pick one):**
- **Show it:** render the posterior, the interval and the channel split (`news 34 · WhatsApp 6`), plus one plain sentence: "Combines news and client WhatsApp messages, weighting each source by how reliable it has been. The range shows how sure the model is." Rename the picker entry to `Combined sentiment (news + WhatsApp)`.
- **Remove it:** drop the metric from the picker until the screen can show it.

**Done when:** no screen offers a number it does not explain, and the coverage list and the metric do not disagree.

---

## Not in this plan

- The 11 high, 12 medium and 8 low findings stay in `UX-AUDIT.md`.
- No refactor, no new screens, no pull request.
- Steps 1, 2 and 4 need a running build to check. I did not start one.
