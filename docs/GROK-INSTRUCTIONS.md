# Instructions for Grok: continue the PRVAiL front-end migration

You are continuing work on PRVAiL (prvail.my), a Malaysian communications-intelligence app. Repo: `commintelligence` (branch `main`). Read this whole file before changing anything.

## Goal
Move the front end from hand-written HTML-string rendering (`index.tsx`, ~8,000 lines) to **React 19 + Vite 6 + Tailwind v4**, one screen at a time. Behaviour, wording and look must not change. Never do a big-bang rewrite.

## Already done (pushed; `main` advances — check `git log --oneline` for the current head)
- `src/ui/ModuleTabs.tsx`: module tab bar (listens for the `prvail:view` event, clicks the matching `.sub-nav-item`).
- `src/screens/Methodology.tsx`: Measure > Methodology & Ethics.
- `src/screens/NewsSources.tsx`: Workspace > News Sources.
- `tests/react-screens.test.js`: renders React screens on the server and asserts on the HTML. Add a test here for every screen you convert.

## The pattern for converting a screen
1. Find `renderXxxView` in `index.tsx`. Keep its data fetching there.
2. Move the markup into `src/screens/Xxx.tsx` as a component. Keep the same class names (daisyUI + the existing `index.css`), the same text, the same element ids.
3. Pass API calls, `showToast`, `showConfirmationModal` etc. in as props (see `NewsSources`). Do not import from `index.tsx`.
4. In `index.tsx` replace the body with `renderReact(container, <Xxx ... />)`.
5. Update any test that read the old markup out of `index.tsx` (several tests read source files as strings), and add a server-render test.
6. Run `npm run verify` (typecheck + all tests, ~100 s). It must be green before every commit.

## Do NOT convert yet
Screens that `workspace-ui.ts` reshapes after drawing (it moves existing DOM nodes, which would fight React): `nusapulse-insights-view` (Sector Analysis), `signal-feed-view`, `client-coverage-view`, `team-members-view`, `workspace-workflow-view`, `veritas-claim-view`, `aegis-scenario-view`, `amplify-composer-view`, `engage-newsroom-view`, `outreach-contacts-view`, `outreach-pitches-view`, `measure-indicators-view`, `signal-image-analysis-view`, `aegis-reputation-view`. Port the layout into the React component first, then remove its entry from `workspace-ui.ts`.
Good next candidates: Objectives & Report (`renderMeasureObjectivesView`), All Clients (`renderPortfolioView`), Clippings, Case Files, 3R Watch.

## Gotchas
- Windows + git-bash: shell escaping eats backslashes in regexes and `\n`. Make edits with an editor or a small script file, not inline shell.
- Tailwind important utilities live in a layer; an unlayered `!important` loses. Older landing CSS uses `html[data-theme] body #landing-page ...` with `!important`.
- Local dev: Vite on 5230, test harness on 8788 (`scripts/dev-harness.mjs`, in-memory DB). A stale harness gives false 500s.
- A stray `postcss.config.mjs` in a parent folder breaks `npm run build` locally; it is not a repo problem.
- `npm run verify` must pass. The pre-push hook runs the whole suite (~100 s), so do not use a short timeout.

## Hard rules
- **Never create, read, print or ask for API tokens, passwords or secrets.** The owner enters them. Never put secrets in the repo.
- **Do not push to `main` without the owner saying yes in that conversation.** A push deploys to production via Cloudflare Pages. Same for D1 migrations and any Cloudflare configuration change.
- Do not bypass outlet bot-blocking. Do not scrape LinkedIn or Facebook.
- Rollout order if relevant: D1 migration, then push, then deploy `cron-worker` if it changed.
- Landing page text is black or white only (exceptions: the red "validate" and the teal V in the wordmark). Source maps stay off. Leave the empty hero image slot; the owner supplies the picture.
- Commit messages: short, say what changed and why. Do not claim a screen "looks right" unless you opened it in a browser.

## Report back with
What you converted, which tests you changed and why, the `npm run verify` result, and anything you could not check (for example the live signed-in app).
