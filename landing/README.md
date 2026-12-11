# PRVAIL landing page

Static landing page for PRVAIL, built with React, Vite, Tailwind CSS v4 and a
Cloudflare Worker (`src/worker/index.ts`) that serves the built site and the
`/api/early-access` form endpoint.

## Develop

```bash
bun install
bun run dev   # http://localhost:5173
```

## Check

```bash
bun run typecheck
bun run build
bun test tests
```

## Early-access form

The beta form posts to `POST /api/early-access`. Set `EARLY_ACCESS_WEBHOOK_URL`
in the Worker environment to forward each request as JSON to your inbox or
chat webhook. Without it, requests are logged only.

All page copy lives in `src/content.ts`.
