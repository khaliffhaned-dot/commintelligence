// WhatsApp Business (Cloud API) client channel. A client connects their OWN number; Meta delivers its messages to our webhook.
//
// SETUP (operator, once):
//   1. In Meta for Developers, create an app with the WhatsApp product (or use your existing one). Business verification is Meta's rule.
//   2. Set two Pages secrets:   WHATSAPP_VERIFY_TOKEN  (any long random string you choose)
//                               WHATSAPP_APP_SECRET    (the app's "App secret", used to check the X-Hub-Signature-256 header)
//   3. In the app's WhatsApp > Configuration, set the callback URL to  https://<your domain>/webhooks/whatsapp  and the verify
//      token to the same value as WHATSAPP_VERIFY_TOKEN. Subscribe to the "messages" field (and "smb_message_echoes" if the client
//      uses the WhatsApp Business app alongside the API, which is how outbound messages are reported).
//   4. Each client number must be attached to that app. In PRVAIL: Signal > Client WhatsApp > Connect, paste the Phone number ID
//      (Meta > WhatsApp > API setup). PRVAIL shows a pairing code: send it as a WhatsApp message to the client number to switch on.
//
// WHAT IS STORED: message text and time only, plus direction. Never phone numbers, WhatsApp IDs or names. Digit runs that look like
// phone numbers and e-mail addresses are blanked out of the text. Messages are deleted after 14 days.
//
// NO ACCESS TOKEN IS STORED. Receiving messages needs none (Meta pushes them to the webhook and the signature proves they are
// Meta's). A per-client access token would only be needed to send messages or download media, which PRVAIL does not do, so it is
// not collected. If sending is added later, store the token encrypted with its own secret, not in plain text.
import { sha256 } from './intel.js';
import { allowAttempt } from './auth.js';
import { audit } from './audit.js';
import { classify } from './classify.js';

export const RETENTION_DAYS = 14;
export const MAX_BODY_BYTES = 262144;       // a webhook delivery is small; refuse anything bigger
export const MAX_TEXT = 1000;
export const PENDING_HOURS = 24;            // an unconfirmed connection frees its phone number ID after this
const RATE_PER_NUMBER_PER_HOUR = 600;

export const whatsappConfigured = (env) => !!(env.WHATSAPP_VERIFY_TOKEN && env.WHATSAPP_APP_SECRET && String(env.WHATSAPP_APP_SECRET).length >= 16);

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Constant-time string comparison (both sides hashed first, so length does not leak). */
export async function safeEqual(a, b) {
    const [x, y] = await Promise.all([sha256(String(a)), sha256(String(b))]);
    let d = 0;
    for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
    return d === 0;
}

/** Checks Meta's "X-Hub-Signature-256: sha256=<hmac of the raw body with the app secret>" header. */
export async function verifySignature(rawBody, header, appSecret) {
    const m = /^sha256=([0-9a-f]{64})$/i.exec(String(header || ''));
    if (!m || !appSecret) return false;
    const key = await crypto.subtle.importKey('raw', enc.encode(appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = hex(await crypto.subtle.sign('HMAC', key, enc.encode(rawBody)));
    return safeEqual(mac, m[1].toLowerCase());
}

/** Blanks phone-number-like digit runs and e-mail addresses, collapses whitespace and shortens. */
export function minimise(text) {
    return String(text || '')
        .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
        .replace(/\+?\d[\d\s().-]{6,}\d/g, (m) => (m.replace(/\D/g, '').length >= 8 ? '[number]' : m))
        .replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
}

export const newPairingCode = () => 'PRVAIL-' + [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(36).padStart(2, '0')).join('').toUpperCase().slice(0, 6);

/**
 * Turns Meta's webhook JSON into [{ phoneNumberId, direction, providerId, text, ts }]. Text messages only: images, voice notes,
 * stickers, reactions and statuses carry no usable text and are skipped. Inbound messages come in the "messages" field; outbound
 * ones only as "message_echoes" from the Business-app coexistence feed (field "smb_message_echoes"), which is not available to
 * every account, so a connection may legitimately show only inbound messages.
 */
export function extractMessages(payload) {
    const out = [];
    for (const entry of (payload && Array.isArray(payload.entry) ? payload.entry : [])) {
        for (const ch of (entry && Array.isArray(entry.changes) ? entry.changes : [])) {
            const v = ch && ch.value;
            const phoneNumberId = v && v.metadata && v.metadata.phone_number_id ? String(v.metadata.phone_number_id) : null;
            if (!phoneNumberId) continue;
            const push = (m, direction) => {
                const body = m && m.type === 'text' && m.text && typeof m.text.body === 'string' ? m.text.body : null;
                if (!body || !m.id) return;
                const ts = Number(m.timestamp);
                out.push({ phoneNumberId, direction, providerId: String(m.id), text: body, ts: Number.isFinite(ts) && ts > 0 ? ts : Math.floor(Date.now() / 1000) });
            };
            for (const m of (Array.isArray(v.messages) ? v.messages : [])) push(m, 'inbound');
            for (const m of (Array.isArray(v.message_echoes) ? v.message_echoes : [])) push(m, 'outbound');
        }
    }
    return out;
}

/**
 * Stores the messages of one webhook delivery. Returns { stored, activated, dropped }.
 * Unknown numbers are ignored; a pending connection stores nothing, it only watches for its pairing code.
 */
export async function ingest(env, messages, request) {
    const now = Math.floor(Date.now() / 1000);
    const result = { stored: 0, activated: 0, dropped: 0 };
    const byNumber = new Map();
    for (const m of messages.slice(0, 200)) { if (!byNumber.has(m.phoneNumberId)) byNumber.set(m.phoneNumberId, []); byNumber.get(m.phoneNumberId).push(m); }

    for (const [phoneNumberId, list] of byNumber) {
        const conn = await env.DB.prepare('SELECT id, org_id, client_id, pairing_code, include_in_coverage, created_at FROM wa_connections WHERE phone_number_id = ?').bind(phoneNumberId).first();
        if (!conn) { result.dropped += list.length; continue; }

        if (conn.pairing_code) { // pending: only the pairing code can switch it on
            if (conn.created_at < now - PENDING_HOURS * 3600) { await env.DB.prepare('DELETE FROM wa_connections WHERE id = ? AND pairing_code IS NOT NULL').bind(conn.id).run(); result.dropped += list.length; continue; }
            if (list.some((m) => m.text.toUpperCase().includes(conn.pairing_code))) {
                await env.DB.prepare('UPDATE wa_connections SET pairing_code = NULL, activated_at = ? WHERE id = ? AND org_id = ?').bind(now, conn.id, conn.org_id).run();
                await audit(env, { orgId: conn.org_id, actor: 'whatsapp', action: 'wa.activate', target: conn.id, detail: 'pairing code received', request });
                result.activated++;
            } else result.dropped += list.length;
            continue;
        }

        if (!conn.include_in_coverage) { result.dropped += list.length; continue; } // switched off: nothing is stored

        if (!(await allowAttempt(env, `wa:${conn.id}`, RATE_PER_NUMBER_PER_HOUR, 3600))) {
            result.dropped += list.length;
            if (await allowAttempt(env, `wa-limit-audit:${conn.id}`, 1, 3600)) await audit(env, { orgId: conn.org_id, actor: 'whatsapp', action: 'wa.rate_limited', target: conn.id, detail: `over ${RATE_PER_NUMBER_PER_HOUR}/hour: extra messages dropped`, request });
            continue;
        }
        const stmt = env.DB.prepare('INSERT OR IGNORE INTO wa_messages (id, org_id, client_id, direction, text, published_at, fetched_at, classified) VALUES (?,?,?,?,?,?,?,0)');
        const rows = [];
        for (const m of list) {
            const text = minimise(m.text);
            if (!text || m.ts < now - RETENTION_DAYS * 86400) continue;
            rows.push(stmt.bind(await sha256(`wa:${conn.id}:${m.providerId}`), conn.org_id, conn.client_id, m.direction, text, m.ts, now));
        }
        if (!rows.length) continue;
        const res = await env.DB.batch(rows);
        const added = res.reduce((n, r) => n + (r.meta && r.meta.changes ? r.meta.changes : 0), 0);
        result.stored += added;
        if (added) {
            await env.DB.prepare('UPDATE wa_connections SET message_count = message_count + ?, last_message_at = ? WHERE id = ? AND org_id = ?').bind(added, now, conn.id, conn.org_id).run();
            // One audit line per connection per hour, so the log shows ingestion is happening without one row per message.
            if (await allowAttempt(env, `wa-ingest-audit:${conn.id}`, 1, 3600)) await audit(env, { orgId: conn.org_id, actor: 'whatsapp', action: 'wa.ingest', target: conn.id, detail: `${added} message(s) stored (hourly sample)`, request });
        }
    }
    return result;
}

/** Deletes messages past retention, and pending connections nobody confirmed. */
export async function purgeWhatsApp(env) {
    const now = Math.floor(Date.now() / 1000);
    await env.DB.batch([
        env.DB.prepare('DELETE FROM wa_messages WHERE published_at < ?').bind(now - RETENTION_DAYS * 86400),
        env.DB.prepare('DELETE FROM wa_connections WHERE pairing_code IS NOT NULL AND created_at < ?').bind(now - PENDING_HOURS * 3600),
    ]);
}

const TAG_BATCH = 12, MAX_TAG_PER_RUN = 48;

/** AI-tags the newest untagged WhatsApp messages (sector, sentiment, audience, risk flag) through the same classifier as the other channels. */
export async function tagWhatsApp(env) {
    if (!env.AI) return { tagged: 0 };
    const { results } = await env.DB.prepare('SELECT id, text FROM wa_messages WHERE classified = 0 ORDER BY published_at DESC LIMIT ?').bind(MAX_TAG_PER_RUN).all();
    const update = env.DB.prepare('UPDATE wa_messages SET sector = ?, sentiment = ?, audience = ?, risk = ?, risk_conf = ?, classified = 1 WHERE id = ?');
    let tagged = 0;
    for (let i = 0; i < results.length; i += TAG_BATCH) {
        const batch = results.slice(i, i + TAG_BATCH);
        try {
            const tags = await classify(env, batch, 'WhatsApp messages between a company and its customers');
            await env.DB.batch(batch.map((m, j) => update.bind(tags[j].sector, tags[j].sentiment, tags[j].audience, tags[j].risk, tags[j].riskConf, m.id)));
            tagged += batch.length;
        } catch (e) {
            console.error('whatsapp classify failed', e && e.message);
        }
    }
    return { tagged };
}
