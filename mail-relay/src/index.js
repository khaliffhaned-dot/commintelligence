// The private mailer Worker. Cloudflare Pages projects cannot hold a send_email binding, so this Worker holds it and the
// app POSTs to it (functions/_lib/email.js, route 2): { to, subject, text, html } with an X-Mailer-Secret header.
//
// Deploy (you do this; the secret and the sending domain stay with you):
//   cd mail-relay
//   npx wrangler secret put MAIL_RELAY_SECRET     # any long random string; the SAME value goes on the Pages project
//   npx wrangler deploy
// Then on the Pages project set MAIL_RELAY_URL (this Worker's address), MAIL_RELAY_SECRET (same value) and EMAIL_FROM
// (an address on the onboarded sending domain). Requires the Workers Paid plan and an onboarded sending domain.
import { safeEqual } from '../../functions/_lib/whatsapp.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export async function handleMail(request, env) {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    if (!env.MAIL_RELAY_SECRET || !(await safeEqual(request.headers.get('X-Mailer-Secret') || '', env.MAIL_RELAY_SECRET))) return json({ error: 'bad_secret' }, 401);
    let b; try { b = await request.json(); } catch { return json({ error: 'bad_json' }, 400); }
    const to = String(b.to || '').trim(), subject = String(b.subject || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to) || !subject) return json({ error: 'bad_message' }, 400);
    if (!env.EMAIL || typeof env.EMAIL.send !== 'function' || !env.EMAIL_FROM) return json({ error: 'not_configured' }, 503);
    try {
        await env.EMAIL.send({ to, from: env.EMAIL_FROM, subject, text: String(b.text || ''), html: b.html || undefined });
        return json({ ok: true });
    } catch (e) {
        console.error('mailer send failed', e && e.message); // never the message: it can carry a secret link
        return json({ error: 'send_failed' }, 502);
    }
}

export default { fetch: (request, env) => handleMail(request, env) };
