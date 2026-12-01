# Dashboard Intelligence Upgrade

## Product goal

Evolve the Executive Briefing from a coverage snapshot into a decision workspace: help a communications team detect a meaningful change, understand the evidence, decide what to do, and measure the result. The goal is differentiated usefulness—not a feature checklist or an unsupported claim of superiority over Cision or Meltwater.

The current briefing already has a strong base: stored Malaysian news coverage, seven-day trends, sentiment estimates, sector and regional views, competitor share of voice, headlines, source context, and a grounded AI summary. Keep those signals traceable and clearly distinguish measured facts from model-generated estimates.

## Product principles

1. **Every insight is inspectable.** A number or alert opens the coverage, time window, filters, and source records behind it.
2. **Show uncertainty, not false precision.** Label AI classifications as estimates, show sample sizes and untagged coverage, and avoid reach or AVE claims without validated data.
3. **Compare like with like.** Make the selected period, previous period, market/client scope, and competitor set explicit. Do not compare incomplete periods as though they were complete.
4. **Turn signals into accountable work.** Let people create a review task from evidence, assign an owner, and later connect the action to an objective or outcome. Never publish or send content automatically from an insight.
5. **Keep the briefing fast.** Load the executive summary first; defer expensive social checks and detail views until requested.
6. **Respect tenant and client boundaries.** Saved views, alerts, evidence, and exports must use the existing organisation and restricted-client access rules.

## Proposed experience

### 1. Decision-oriented overview

- Retain the current status ticker and four KPI tiles, but make each tile open its filtered evidence view.
- Add a period selector with clear presets (7, 30, and 90 days) and an explicit comparison period. Persist the choice as a per-user saved view only after the backend supports it.
- Add a concise “What changed” panel built from deterministic comparisons: volume change, sentiment movement, new or accelerating topics, and the strongest source/sector changes. Each statement must link to the records and include its denominator.
- Surface objectives that are behind alongside the evidence relevant to them, without presenting correlation as causation.

### 2. Explainable alerts and narratives

- Provide configurable alert rules for an unusual volume increase, a sustained negative-sentiment change, a named-entity mention, and a high-priority topic.
- Require minimum sample sizes and a baseline before declaring an anomaly. Show the rule, observed value, baseline, comparison window, and matched articles.
- Deduplicate alerts around a story/topic, support acknowledge, assign, and resolve actions, and retain an audit trail.
- Keep AI-generated summaries grounded in stored articles, with citations beside each material claim. Clearly identify claims that could not be supported by retrieved coverage.

### 3. Evidence-first coverage explorer

- Make charts, map regions, sectors, topics, and share-of-voice segments act as filters for one shared evidence list.
- Add filters for client, outlet, language, region, sector, sentiment, and date where the stored data actually supports them.
- Show a clustering explanation and provide access to the original headlines; do not hide distinct reporting behind a cluster.
- Add exportable evidence packs with source URL, publication time, collection time, and classification status. Preserve existing permission checks and report methodology.

### 4. Measurement and action loop

- Connect a signal to an existing objective or indicator and show activity, output, outcome, and impact separately.
- Allow an analyst to record a human-reviewed classification or note with attribution; keep the original model estimate available for audit.
- Add saved reports and scheduled delivery only after recipient permissions, client visibility, and delivery failure handling are defined.
- Keep social listening opt-in and visibly identify provider, coverage limitations, and credit cost.

### 5. Data confidence and coverage health

- Replace a text-only AI-tagged percentage with an accessible coverage-quality display: tagged versus untagged volume, source count, freshness, and collection gaps when those values are available.
- Distinguish “no mentions found” from “source not monitored,” “collection failed,” and “not enough data.”
- Show language and outlet coverage limitations next to the relevant chart, not only in methodology documentation.

## Delivery sequence

### Phase 1 — Evidence and comparison foundations

1. Define a typed dashboard response contract for date range, comparison range, scope, coverage totals, quality metadata, and evidence references.
2. Add period comparison to overview queries with parameterized SQL and bounded date ranges.
3. Add a reusable filtered evidence view and wire existing chart/KPI interactions to it.
4. Add tests for empty and partial periods, equal-period comparisons, zero denominators, restricted-client scope, and source links.

**Exit criteria:** every headline metric can be traced to stored records; partial windows are labelled; existing dashboard IDs, PDF exports, and overview calculations remain covered by regression tests.

### Phase 2 — Useful, explainable signals

1. Implement deterministic alert rules with explicit minimum sample sizes and baselines.
2. Persist alert state and acknowledgement/assignment actions with organisation scope, client access checks, audit events, and idempotent writes.
3. Show the rule inputs and linked evidence in each alert.
4. Add evaluation fixtures for false-positive-prone edge cases and ensure the UI does not overstate AI sentiment certainty.

**Exit criteria:** an alert can be reproduced from its displayed inputs, is permission-checked, and can be acknowledged without losing its evidence or audit history.

### Phase 3 — Measurement, saved views, and delivery

1. Add per-user saved filters and views, scoped to the user's organisation and visible clients.
2. Connect review tasks and objectives to evidence using existing workflow and measurement primitives.
3. Add scheduled report delivery only with opt-in recipients, access revalidation at send time, delivery logs, and retry controls.
4. Validate performance with realistic article volumes and ensure expensive provider calls remain user-triggered.

**Exit criteria:** saved views cannot reveal restricted-client data; scheduled reports are auditable and failures are visible; dashboard performance and accessibility budgets pass.

## Technical guardrails

- Keep the dashboard renderer and data fetching consistent with the existing React 19/Tailwind 4 integration; do not move chart initialization ahead of the synchronous React render.
- Preserve the existing element IDs consumed by `index.tsx`, chart/map initialization, and PDF export unless the consumer is migrated in the same change.
- Validate API query parameters at the boundary, cap date ranges and result sizes, and use prepared statements for every query.
- Keep shared public-news aggregates separate from organisation-specific objectives, saved views, alert state, and client-scoped evidence.
- Follow `functions/api/_middleware.js` for authentication, tenant isolation, restricted-client access, CSRF, quotas, and audit behavior.
- Add deterministic tests for both pure comparison/alert helpers and route-level authorisation and failure modes. Run `npm run verify` before merging.
- Use accessible controls and chart alternatives: keyboard operation, labelled filters, visible focus, and a textual summary of key chart values.
- Maintain the existing no-AVE policy and document source, language, provider, and classification limitations wherever metrics are presented.

## Competitive validation

Before claiming the product is more powerful than an incumbent, compare workflows with real communications teams. Measure time to detect a material change, time to reach source evidence, alert precision, report preparation time, and the rate at which insights lead to completed follow-up. Prioritize improvements that measurably outperform the team's current workflow rather than adding breadth without trust or adoption.
