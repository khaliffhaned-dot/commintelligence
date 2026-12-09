import { json, sha256 } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { requireOwner } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';
import { encryptSecret, decryptSecret, mfaConfigured } from '../_lib/totp.js';
import { waAlertsConfigured, normalizePhone, sendAlertTemplate, templateName, MAX_RECIPIENTS } from '../_lib/wa-alerts.js';

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// WhatsApp alert recipients: who receives live brand alerts as WhatsApp messages. Owners only manage the list.
// GET    /api/wa-alerts                       -> { configured, canManage, template, recipients: [{ id, label, last4, optedInAt }] } (numbers are never returned)
// POST   /api/wa-alerts { phone, label?, optIn: true }   -> owner. optIn must be true: the owner confirms this person agreed to receive alerts.
// POST   /api/wa-alerts?test=<id>             -> owner. Sends a sample alert to that recipient so the template and number can be checked.
// DELETE /api/wa-alerts?id=                   -> owner. Removes the number.
export async function onRequestGet({ env, data }) {
    const orgId = data.auth.org.id;
    const { results } = await env.DB.prepare('SELECT id, label, phone_last4 AS last4, opted_in_at AS optedInAt FROM wa_alert_recipients WHERE org_id = ? ORDER BY created_at LIMIT ?').bind(orgId, MAX_RECIPIENTS).all();
    return json({ configured: waAlertsConfigured(env), canManage: data.auth.role === 'owner', template: templateName(env), max: MAX_RECIPIENTS, recipients: results }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const orgId = data.auth.org.id;
    const u = new URL(request.url);

    const testId = u.searchParams.get('test');
    if (testId) {
        if (!waAlertsConfigured(env)) return json({ error: 'WhatsApp alerts are not switched on for this site yet. The operator needs to set WHATSAPP_SEND_TOKEN and WHATSAPP_SEND_PHONE_NUMBER_ID.' }, 503);
        if (!(await allowAttempt(env, `wa-alert-test:${orgId}`, 5, 3600))) return json({ error: 'Too many test messages. Try again later.' }, 429);
        const row = await env.DB.prepare('SELECT phone_enc FROM wa_alert_recipients WHERE id = ? AND org_id = ?').bind(testId, orgId).first();
        if (!row) return json({ error: 'Not found.' }, 404);
        const r = await sendAlertTemplate(env, await decryptSecret(env, row.phone_enc), ['Test client', 'PRVAIL', 'This is a test alert. Nothing is wrong.', 'Open PRVAIL']);
        await auditAs(env, data, request, 'wa.alert.test', testId, r.ok ? 'sent' : 'failed');
        return r.ok ? json({ ok: true }) : json({ error: `WhatsApp said: ${r.error}` }, 502);
    }

    if (!mfaConfigured(env)) return json({ error: 'The site operator needs to set MFA_ENCRYPTION_KEY (32 or more characters) so numbers can be stored encrypted.' }, 503);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    if (b.optIn !== true) return json({ error: 'Confirm that this person agreed to receive WhatsApp alerts. WhatsApp only allows messaging people who opted in.' }, 400);
    const phone = normalizePhone(b.phone);
    if (!phone) return json({ error: 'Enter the number with its country code, digits only, for example 60123456789 (not 0123456789).' }, 400);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM wa_alert_recipients WHERE org_id = ?').bind(orgId).first();
    if (n.n >= MAX_RECIPIENTS) return json({ error: `Limit of ${MAX_RECIPIENTS} WhatsApp alert recipients reached.` }, 400);
    const id = crypto.randomUUID(), now = Math.floor(Date.now() / 1000);
    try {
        await env.DB.prepare('INSERT INTO wa_alert_recipients (id, org_id, label, phone_enc, phone_hash, phone_last4, opted_in_at, opted_in_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
            .bind(id, orgId, clip(b.label, 80) || null, await encryptSecret(env, phone), await sha256(`wa-alert:${orgId}:${phone}`), phone.slice(-4), now, data.auth.user.id, now).run();
    } catch (e) {
        if (/UNIQUE/i.test(String(e && e.message))) return json({ error: 'That number is already on the list.' }, 409);
        throw e;
    }
    await auditAs(env, data, request, 'wa.alert.add', id, `number ending ${phone.slice(-4)}, opt-in confirmed`);
    return json({ ok: true, id });
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    const orgId = data.auth.org.id;
    const cur = await env.DB.prepare('SELECT id FROM wa_alert_recipients WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!cur) return json({ error: 'Not found.' }, 404);
    await env.DB.prepare('DELETE FROM wa_alert_recipients WHERE id = ? AND org_id = ?').bind(id, orgId).run();
    await auditAs(env, data, request, 'wa.alert.remove', id);
    return json({ ok: true });
}
