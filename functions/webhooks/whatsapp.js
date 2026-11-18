// Meta WhatsApp Cloud API webhook. Lives outside /api/ on purpose: Meta sends no session cookie and no CSRF header, so the
// signature on the body (and the verify token for the one-off GET handshake) is what authenticates it. See _lib/whatsapp.js.
import { json } from '../_lib/intel.js';
import { MAX_BODY_BYTES, extractMessages, ingest, safeEqual, verifySignature, whatsappConfigured } from '../_lib/whatsapp.js';

const off = () => json({ error: 'Not found.' }, 404);

// GET: Meta's subscription handshake. Echo hub.challenge only when the verify token matches.
export async function onRequestGet({ request, env }) {
    if (!whatsappConfigured(env)) return off();
    const q = new URL(request.url).searchParams;
    if (q.get('hub.mode') === 'subscribe' && (await safeEqual(q.get('hub.verify_token') || '', env.WHATSAPP_VERIFY_TOKEN))) {
        const challenge = String(q.get('hub.challenge') || '').slice(0, 200);
        return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
    }
    return json({ error: 'Forbidden.' }, 403);
}

// POST: a delivery of messages. Bad signature -> 401. Everything else answers 200 quickly, so Meta does not retry or disable the hook.
export async function onRequestPost({ request, env }) {
    if (!whatsappConfigured(env)) return off();
    const declared = Number(request.headers.get('Content-Length') || 0);
    if (declared > MAX_BODY_BYTES) return json({ error: 'Too large.' }, 413);
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return json({ error: 'Too large.' }, 413);
    if (!(await verifySignature(raw, request.headers.get('X-Hub-Signature-256'), env.WHATSAPP_APP_SECRET))) return json({ error: 'Bad signature.' }, 401);
    let payload;
    try { payload = JSON.parse(raw); } catch { return json({ ok: true, ignored: true }); }
    try {
        const r = await ingest(env, extractMessages(payload), request);
        return json({ ok: true, ...r });
    } catch (e) {
        console.error('whatsapp ingest failed', e && e.message);
        return json({ ok: true, error: 'ingest failed' }); // still 200: a retry would not fix it and would repeat the work
    }
}
