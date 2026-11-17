// Outgoing email. Uses a Cloudflare Email Service `send_email` binding named EMAIL when one is configured.
// When it is not (it needs an onboarded sending domain and the Workers Paid plan), nothing is sent and callers fall back
// to showing a copyable link to the person who triggered the action. EMAIL_FROM is the verified sender address.

export const emailConfigured = (env) => !!(env.EMAIL && typeof env.EMAIL.send === 'function' && env.EMAIL_FROM);

/** Sends one message. Never throws: returns { sent, reason }. Never logs the message body (it can contain a secret link). */
export async function sendEmail(env, { to, subject, text, html }) {
    if (!emailConfigured(env)) return { sent: false, reason: 'not_configured' };
    try {
        await env.EMAIL.send({ to, from: env.EMAIL_FROM, subject, text, html: html || undefined });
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
<p><a href="${esc(url)}" style="display:inline-block;background:#c62828;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">${esc(buttonText)}</a></p>
<p style="font-size:12px;color:#666">If the button does not work, copy this link into your browser:<br>${esc(url)}</p>
<p style="font-size:12px;color:#666">${esc(footer)}</p><p style="font-size:12px;color:#999">${esc(appName)}</p></div>`;
    return { text, html };
}

/** The public origin of the app, for links. Taken from the request, never from a client-supplied header. */
export const appOrigin = (request) => new URL(request.url).origin;
