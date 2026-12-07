// WhatsApp brand alerts. When a live alert is created (functions/_lib/livealerts.js), every opted-in recipient of the organisation gets
// it as a WhatsApp TEMPLATE message from ONE PRVAIL Business number (the operator's), through the Cloud API.
//
// SETUP (operator, once):
//   1. In Meta Business settings, create a System User with the whatsapp_business_messaging and whatsapp_business_management
//      permissions and generate a token that does not expire. Set it as the Pages secret WHATSAPP_SEND_TOKEN.
//   2. Set WHATSAPP_SEND_PHONE_NUMBER_ID to the sending number's Phone number ID (WhatsApp > API setup).
//   3. Create and get approved a UTILITY template named brand_mention_alert (or set WHATSAPP_ALERT_TEMPLATE) with four body variables:
//        Brand alert: {{1}}. Source: {{2}}. Headline: {{3}}. Link: {{4}}
//      and set WHATSAPP_ALERT_LANG if it is not "en".
//   4. MFA_ENCRYPTION_KEY must be set: recipients' numbers are stored encrypted with it.
// WhatsApp's rule: only message people who agreed. An owner confirms that for each number when adding it, and it is recorded.
import { GRAPH } from './facebook.js';
import { mfaConfigured, decryptSecret } from './totp.js';

export const MAX_RECIPIENTS = 10;      // per organisation
const MAX_ALERTS_PER_RUN = 5;          // per organisation per batch; the rest are on the dashboard
const MAX_MESSAGES_PER_RUN = 25;

export const waAlertsConfigured = (env) => !!(env && env.WHATSAPP_SEND_TOKEN && String(env.WHATSAPP_SEND_TOKEN).length >= 20 && /^\d{6,25}$/.test(String(env.WHATSAPP_SEND_PHONE_NUMBER_ID || '')) && mfaConfigured(env));
export const templateName = (env) => String(env.WHATSAPP_ALERT_TEMPLATE || 'brand_mention_alert');
export const templateLang = (env) => String(env.WHATSAPP_ALERT_LANG || 'en');

/** A number with its country code, digits only (8 to 15 digits, no leading zero). Returns null if it is not one. */
export function normalizePhone(v) {
    const d = String(v ?? '').replace(/[\s().+-]/g, '');
    return /^[1-9]\d{7,14}$/.test(d) ? d : null;
}

/** A template parameter: one line, no runs of spaces, shortened. WhatsApp refuses newlines, tabs and 4 or more spaces in a parameter. */
export const param = (v, max = 300) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || '-';

/** Sends the alert template to one number. Returns { ok } or { ok: false, error } with no token in it. */
export async function sendAlertTemplate(env, to, [brand, source, headline, link], fetchImpl = fetch) {
    try {
        const res = await fetchImpl(`${GRAPH}/${env.WHATSAPP_SEND_PHONE_NUMBER_ID}/messages`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${env.WHATSAPP_SEND_TOKEN}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                messaging_product: 'whatsapp', to, type: 'template',
                template: { name: templateName(env), language: { code: templateLang(env) }, components: [{ type: 'body', parameters: [param(brand, 100), param(source, 100), param(headline, 300), param(link, 400)].map((text) => ({ type: 'text', text })) }] },
            }),
        });
        if (res.ok) return { ok: true };
        let body = null;
        try { body = await res.json(); } catch { /* not JSON */ }
        const e = body && body.error;
        return { ok: false, error: ((e && e.code ? `(#${e.code}) ` : '') + String((e && e.message) || `HTTP ${res.status}`)).replace(/Bearer\s+\S+/gi, 'Bearer …').slice(0, 200) };
    } catch {
        return { ok: false, error: 'Could not reach WhatsApp.' };
    }
}

/** Sends the new alerts of one organisation to its recipients. Returns how many messages went out. */
export async function whatsappAlert(env, orgId, alerts, fetchImpl = fetch) {
    if (!waAlertsConfigured(env) || !alerts.length) return 0;
    const { results } = await env.DB.prepare('SELECT id, phone_enc FROM wa_alert_recipients WHERE org_id = ? ORDER BY created_at LIMIT ?').bind(orgId, MAX_RECIPIENTS).all();
    if (!results.length) return 0;
    const numbers = [];
    for (const r of results) { try { numbers.push(await decryptSecret(env, r.phone_enc)); } catch { console.error('wa alert recipient could not be decrypted'); } }
    let sent = 0;
    const done = new Set();
    for (const a of alerts.slice(0, MAX_ALERTS_PER_RUN)) {
        for (const to of numbers) {
            if (sent >= MAX_MESSAGES_PER_RUN) break;
            const r = await sendAlertTemplate(env, to, [a.clientName, a.source || 'News', a.title, a.url || 'Open PRVAIL'], fetchImpl);
            if (r.ok) { sent++; done.add(a.id); } else console.error('wa alert failed', r.error);
        }
    }
    for (const id of done) await env.DB.prepare('UPDATE alerts SET whatsapped = 1 WHERE id = ? AND org_id = ?').bind(id, orgId).run();
    return sent;
}
