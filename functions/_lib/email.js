// Outgoing email. Uses a Cloudflare Email Service `send_email` binding named EMAIL when one is configured.
// When it is not (it needs an onboarded sending domain and the Workers Paid plan), nothing is sent and callers fall back
// to showing a copyable link to the person who triggered the action. EMAIL_FROM is the verified sender address.

// Two ways to send, tried in this order:
//   1. a send_email binding named EMAIL on this project (needs EMAIL_FROM), or
//   2. a private mailer Worker that holds the binding: MAIL_RELAY_URL and MAIL_RELAY_SECRET, with EMAIL_FROM saying who it sends as.
// Cloudflare Pages projects cannot hold a send_email binding, so the second way is what runs in production.
const hasBinding = (env) => !!(env.EMAIL && typeof env.EMAIL.send === 'function' && env.EMAIL_FROM);
// Cloudflare Email Service REST API: CF_EMAIL_TOKEN (a secret: an API token with only the Email Sending permission), CF_ACCOUNT_ID and EMAIL_FROM.
const accountId = (env) => env.CF_ACCOUNT_ID || env.CF_EMAIL_ID; // either name works
const hasRest = (env) => !!(env.CF_EMAIL_TOKEN && accountId(env) && env.EMAIL_FROM);
const hasRelay = (env) => !!(env.MAIL_RELAY_URL && env.MAIL_RELAY_SECRET && env.EMAIL_FROM);
export const emailConfigured = (env) => hasBinding(env) || hasRest(env) || hasRelay(env);

/** Sends one message. Never throws: returns { sent, reason }. Never logs the message body (it can contain a secret link). */
export async function sendEmail(env, { to, subject, text, html }) {
    if (!emailConfigured(env)) return { sent: false, reason: 'not_configured' };
    try {
        if (hasBinding(env)) { await env.EMAIL.send({ to, from: env.EMAIL_FROM, subject, text, html: html || undefined }); return { sent: true }; }
        if (hasRest(env)) {
            const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId(env))}/email/sending/send`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.CF_EMAIL_TOKEN}` }, body: JSON.stringify({ to, from: env.EMAIL_FROM, subject, text, html: html || undefined }) });
            if (!r.ok) { let code = 'rest_' + r.status; try { const j = await r.json(); const e0 = j && j.errors && j.errors[0]; if (e0 && (e0.code || e0.message)) code = String(e0.code || e0.message).slice(0, 40); } catch { /* not JSON */ } console.error('email rest refused', r.status, code); return { sent: false, reason: code }; }
            return { sent: true };
        }
        const res = await fetch(env.MAIL_RELAY_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mailer-Secret': env.MAIL_RELAY_SECRET }, body: JSON.stringify({ to, subject, text, html: html || undefined }) });
        if (!res.ok) { let code = 'relay_' + res.status; try { const j = await res.json(); if (j && j.error) code = String(j.error).slice(0, 40); } catch { /* not JSON */ } console.error('email relay refused', res.status, code); return { sent: false, reason: code }; }
        return { sent: true };
    } catch (e) {
        console.error('email send failed', e && e.code, e && e.message);
        return { sent: false, reason: (e && e.code) || 'send_failed' };
    }
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** A plain, accessible message with one call-to-action link. Both text and HTML parts are included. */
export function linkEmail({ appName = 'PRVAIL', heading, lines, buttonText, url, footer }) {
    const text = [heading, '', ...lines, '', `${buttonText}: ${url}`, '', footer].join('\n');
    const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#222">
<h2 style="margin:0 0 12px">${esc(heading)}</h2>${lines.map((l) => `<p>${esc(l)}</p>`).join('')}
<p><a href="${esc(url)}" style="display:inline-block;background:#f59e0b;color:#020617;font-weight:600;padding:10px 18px;border-radius:6px;text-decoration:none">${esc(buttonText)}</a></p>
<p style="font-size:12px;color:#666">If the button does not work, copy this link into your browser:<br>${esc(url)}</p>
<p style="font-size:12px;color:#666">${esc(footer)}</p><p style="font-size:12px;color:#999">${esc(appName)}</p></div>`;
    return { text, html };
}

/** The public origin of the app, for links. Taken from the request, never from a client-supplied header. */
export const appOrigin = (request) => new URL(request.url).origin;
