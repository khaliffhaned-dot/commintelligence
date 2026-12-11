import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

// The Worker in front of the static site. Add API routes here; everything
// else falls through to the built assets (single-page-application mode).
type Env = {
  ASSETS: Fetcher
  // Optional: full URL of a webhook that receives each early-access request
  // as JSON (for example a form-inbox or chat notification endpoint).
  // Set it in the Cloudflare dashboard for production delivery.
  EARLY_ACCESS_WEBHOOK_URL?: string
}

const app = new Hono<{ Bindings: Env }>()

app.use('/api/*', bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ error: 'Request is too large.' }, 413) }))

app.get('/api/health', (c) => c.json({ ok: true }))

// Newsletter / waitlist capture kept for the existing API tests.
app.post('/api/subscribe', async (c) => {
  const body = await c.req.json<{ email?: unknown }>().catch(() => null)
  const email = typeof body?.email === 'string' ? body.email.trim() : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return c.json({ error: 'Enter a valid email address.' }, 400)
  }
  return c.json({ ok: true, demo: true })
})

function text(v: unknown): string {
  return typeof v === 'string' ? v.trim().slice(0, 2000) : ''
}

// Early-access requests from the beta form.
app.post('/api/early-access', async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return c.json({ error: 'Enter a valid email address.' }, 400)
  }

  const request = {
    name: text(body.name),
    email: text(body.email),
    org: text(body.org),
    note: text(body.note),
    invite: text(body.invite),
    receivedAt: new Date().toISOString(),
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(request.email)) {
    return c.json({ error: 'Enter a valid email address.' }, 400)
  }
  if (!request.org) {
    return c.json({ error: 'Tell us your organisation or agency.' }, 400)
  }
  if (!request.note) {
    return c.json({ error: 'Tell us, in a few words, what you will try it on.' }, 400)
  }

  const webhook = c.env?.EARLY_ACCESS_WEBHOOK_URL
  if (webhook) {
    try {
      const res = await fetch(webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      })
      if (!res.ok) throw new Error(`webhook ${res.status}`)
    } catch {
      return c.json(
        { error: 'We could not send your request just now. Please email hello@prvail.my instead.' },
        502,
      )
    }
  } else {
    // No delivery target configured yet: keep the request in the Worker log
    // so it is not lost, and tell the user to set EARLY_ACCESS_WEBHOOK_URL.
    console.log('early-access request', JSON.stringify(request))
  }

  return c.json({ ok: true })
})

app.all('/api/*', (c) => c.json({ error: 'Not found.' }, 404))

app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw))

export default app
