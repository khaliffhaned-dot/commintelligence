# PRVAIL landing page

A warm, light marketing page for PRVAIL, the communications intelligence
platform for Malaysian comms teams and PR agencies: a live headline strip, the
hero in four languages, a still of the Executive Briefing, what it does, the
trust and coverage lists, the early-access programme and the footer.

Every section is its own component and all copy lives in one file.

## Run it

```sh
bun install
bun run dev        # http://localhost:5173 (Vite + the Worker in workerd)
bun run build      # dist/client (assets) + dist/saas_landing/index.js (Worker)
```

## Edit it

- `src/content.ts` holds every string, headline language, list and link. Start there.
- `src/sections/*` are the page sections. `src/App.tsx` stacks them; delete or
  reorder lines there to remove or move a section.
- `src/styles.css` holds the design tokens: paper background, ink, teal action
  colour, seal red for the hand-written word, IBM Plex Sans and Caveat. Every
  rounded rectangle is a squircle via `corner-shape`; true circles use `.round`.
  Bordered surfaces use the `depth` utility instead of a border.
- `src/components/DashboardMock.tsx` is the Executive Briefing still in the hero.
- `src/worker/index.ts` is the Cloudflare Worker. `/api/subscribe` is a demo
  endpoint kept for the Worker tests; the page has no email form.

## Deploy with Freebuff Sites

`deploy.json` already points at the build output. After `bun run build`, deploy
it with the `sites_deploy` tool (or the Sites API) from this directory.
