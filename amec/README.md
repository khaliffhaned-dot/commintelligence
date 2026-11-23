# AMEC Ease-of-Use Module

Implements the IEF-guided campaign setup wizard, progress ribbon, and metric cards for PRVAiL.

## Vanilla TypeScript (current stack)
- `wizard.ts` — step definitions and renderer
- `progress-ribbon.ts` — seven-stage ribbon
- `metric-card.ts` — card with stage tag and calculation drawer
- `amec.css` — styles

Import and call the render functions from `index.tsx` or a Measure view.

## React + Tailwind reference
See `react/` for drop-in components. Add Tailwind to the project to use them.

## Design rules
- Questions use plain language; AMEC stage is shown only as metadata.
- Every metric card has a “How this is calculated” drawer.
- AI estimates are always labelled.
- Report builder blocks stage mixing (see warning copy).

## Dashboard redesign components
- `dashboard-metric-card.ts` — Top metric card with AMEC stage tag and delta badge
- `headline-row.ts` — Headline row as Alert Inbox format (severity rail, New marker, hover actions)
- `react/DashboardMetricCard.tsx` and `react/HeadlineRow.tsx` — React + Tailwind versions

## Interactive launchpad (dashboard)
- Metric cards are clickable doorways into Monitor / Measure / Protect
- Executive summary callouts with AI estimate label and deep-links
- Headline list is a Top 5 preview of Protect with "View all alerts"

## Enterprise visual system
Restrained borders, tighter type scale, uppercase stage tags, subtle hover elevation. Severity rails are thinner. AI estimates remain clearly labelled but visually quiet.
