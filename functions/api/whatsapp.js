import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { requireOwner } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';
import { clientScope, loadClient, canAccessClientId } from '../_lib/clientaccess.js';
import { newPairingCode, whatsappConfigured, RETENTION_DAYS } from '../_lib/whatsapp.js';

const MAX_CONNECTIONS = 10; // per organisation
const PAGE = 50;

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const isId = (v) => /^\d{8,20}$/.test(v); // Meta's phone number ID: digits only (it is not the phone number)

// GET    /api/whatsapp                         -> connections of this organisation (+ whether the operator has set the webhook secrets)
// GET    /api/whatsapp?messages=1&clientId=&before=<unix>&limit=  -> stored messages, newest first (only connections included in coverage)
// POST   /api/whatsapp { clientId, phoneNumberId, label? }   -> owner only. Starts a PENDING connection and returns its pairing code.
// PATCH  /api/whatsapp?id=  { includeInCoverage?, label? }   -> owner only. Switching coverage off also stops storing new messages.
// DELETE /api/whatsapp?id=                                   -> owner only. Removes the connection and its stored messages.
export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id;
    const u = new URL(request.url);

    if (u.searchParams.get('messages')) {
        const limit = Math.min(Math.max(parseInt(u.searchParams.get('limit') || String(PAGE), 10) || PAGE, 1), 100);
        const before = parseInt(u.searchParams.get('before') || '', 10);
        const clientId = u.searchParams.get('clientId');
        const args = [orgId];
        let where = 'm.org_id = ? AND c.include_in_coverage = 1 AND c.pairing_code IS NULL';
        if (clientId) { where += ' AND m.client_id = ?'; args.push(clientId); }
        const sc = clientScope(data.auth, 'm.client_id');
        where += ` AND ${sc.clause}`; args.push(...sc.args);
        if (Number.isFinite(before)) { where += ' AND m.published_at < ?'; args.push(before); }
        const { results } = await env.DB.prepare(
            `SELECT m.id, m.client_id AS clientId, m.direction, m.text, m.published_at AS publishedAt, m.sector, m.sentiment, m.audience, m.risk, m.risk_conf AS riskConf, m.classified
             FROM wa_messages m JOIN wa_connections c ON c.client_id = m.client_id AND c.org_id = m.org_id
             WHERE ${where} ORDER BY m.published_at DESC LIMIT ?`,
        ).bind(...args, limit).all();
        return json({ items: results, retentionDays: RETENTION_DAYS, minConf: data.auth.org.riskMinConf ?? 60 }, 200, { 'Cache-Control': 'no-store' });
    }

    const sc2 = clientScope(data.auth, 'c.client_id');
    const { results } = await env.DB.prepare(
        `SELECT c.id, c.client_id AS clientId, cl.name AS clientName, c.phone_number_id AS phoneNumberId, c.label, c.pairing_code AS pairingCode,
                c.include_in_coverage AS includeInCoverage, c.message_count AS messageCount, c.last_message_at AS lastMessageAt, c.created_at AS createdAt
         FROM wa_connections c LEFT JOIN clients cl ON cl.id = c.client_id AND cl.org_id = c.org_id
         WHERE c.org_id = ? AND ${sc2.clause} ORDER BY c.created_at DESC LIMIT ?`,
    ).bind(orgId, ...sc2.args, MAX_CONNECTIONS).all();
    return json({
        connections: results.map((r) => ({ ...r, status: r.pairingCode ? 'pending' : 'active', includeInCoverage: !!r.includeInCoverage })),
        serverConfigured: whatsappConfigured(env), webhookPath: '/webhooks/whatsapp', canManage: data.auth.role === 'owner', retentionDays: RETENTION_DAYS,
    }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    if (!whatsappConfigured(env)) return json({ error: 'WhatsApp is not switched on for this site yet. The operator needs to set WHATSAPP_VERIFY_TOKEN and WHATSAPP_APP_SECRET.' }, 503);
    const orgId = data.auth.org.id;
    if (!(await allowAttempt(env, `wa-connect:${orgId}`, 10, 3600))) return json({ error: 'Too many attempts. Try again later.' }, 429);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }

    const phoneNumberId = clip(b.phoneNumberId, 30);
    if (!isId(phoneNumberId)) return json({ error: 'Enter the Phone number ID from Meta (digits only, not the phone number).' }, 400);
    const client = await loadClient(env, data.auth, b.clientId, { columns: 'id, name' });
    if (!client) return json({ error: 'Choose one of your clients.' }, 400);
    const has = await env.DB.prepare('SELECT 1 AS x FROM wa_connections WHERE org_id = ? AND client_id = ?').bind(orgId, client.id).first();
    if (has) return json({ error: 'This client already has a WhatsApp connection. Disconnect it first to use another number.' }, 409);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM wa_connections WHERE org_id = ?').bind(orgId).first();
    if (n.n >= MAX_CONNECTIONS) return json({ error: `Limit of ${MAX_CONNECTIONS} WhatsApp connections reached.` }, 400);

    const id = crypto.randomUUID(), code = newPairingCode(), now = Math.floor(Date.now() / 1000);
    try {
        await env.DB.prepare('INSERT INTO wa_connections (id, org_id, client_id, phone_number_id, label, pairing_code, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)')
            .bind(id, orgId, client.id, phoneNumberId, clip(b.label, 80) || null, code, data.auth.user.id, now).run();
    } catch (e) {
        if (/UNIQUE/i.test(String(e && e.message))) return json({ error: 'That number is already connected (here or elsewhere). If it is yours, disconnect it first or contact support.' }, 409);
        throw e;
    }
    await auditAs(env, data, request, 'wa.connect', client.name, `phone number id ending ${phoneNumberId.slice(-4)}`);
    return json({ ok: true, id, pairingCode: code, expiresInHours: 24 });
}

export async function onRequestPatch({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const cur = await env.DB.prepare('SELECT id, label, include_in_coverage, client_id FROM wa_connections WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!cur || !(await canAccessClientId(env, data.auth, cur.client_id))) return json({ error: 'Not found.' }, 404);
    const include = b.includeInCoverage === undefined ? cur.include_in_coverage : (b.includeInCoverage ? 1 : 0);
    const label = b.label === undefined ? cur.label : (clip(b.label, 80) || null);
    await env.DB.prepare('UPDATE wa_connections SET include_in_coverage = ?, label = ? WHERE id = ? AND org_id = ?').bind(include, label, id, orgId).run();
    if (include !== cur.include_in_coverage) await auditAs(env, data, request, 'wa.coverage', id, include ? 'included in coverage' : 'excluded from coverage');
    return json({ ok: true });
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    const orgId = data.auth.org.id;
    const cur = await env.DB.prepare('SELECT client_id FROM wa_connections WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!cur || !(await canAccessClientId(env, data.auth, cur.client_id))) return json({ error: 'Not found.' }, 404);
    await env.DB.batch([
        env.DB.prepare('DELETE FROM wa_messages WHERE org_id = ? AND client_id = ?').bind(orgId, cur.client_id),
        env.DB.prepare('DELETE FROM wa_connections WHERE id = ? AND org_id = ?').bind(id, orgId),
    ]);
    await auditAs(env, data, request, 'wa.disconnect', id, 'connection and stored messages deleted');
    return json({ ok: true });
}
