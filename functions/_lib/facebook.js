// Facebook Page mentions (Graph API). A connected Page's tagged posts and comments are read with its Page access token.
//
// SETUP (per client, by an organisation owner):
//   1. The Page's admin creates or uses a Meta app and a Page access token with the permissions pages_show_list,
//      pages_read_engagement and pages_read_user_content (Meta may require App Review for pages the app does not itself administer).
//   2. In PRVAIL: Monitor > Client Facebook > Connect: choose the client, paste the Page ID and the Page access token.
//      PRVAIL checks them against the Graph API before saving anything.
//
// WHAT IS STORED: the mention's text, its public link and its time. Never author names or IDs. Phone-number-like digits and e-mail
// addresses are blanked out. Mentions are deleted after 14 days. The token is stored AES-GCM encrypted with MFA_ENCRYPTION_KEY, is
// never sent back to the browser, is removed with the connection, and is not part of the organisation's data export.
import { sha256 } from './intel.js';
import { audit } from './audit.js';
import { classify } from './classify.js';
import { minimise } from './whatsapp.js';
import { mfaConfigured, encryptSecret, decryptSecret } from './totp.js';

export const GRAPH = 'https://graph.facebook.com/v21.0';
export const THREADS = 'https://graph.threads.net/v1.0';   // Threads API (graph.threads.com serves the same API)
export const PLATFORMS = ['facebook', 'threads'];
export const platformOf = (v) => (v === 'threads' ? 'threads' : 'facebook');
export const RETENTION_DAYS = 14;
export const MAX_PAGES = 10;            // per organisation
export const MAX_TEXT = 1000;
const PER_PAGE_LIMIT = 50;              // tagged items read per page per check
const COOLDOWN_SECONDS = 1200;          // a Page is read at most every 20 minutes

export const facebookConfigured = (env) => mfaConfigured(env);
export const isPageId = (v) => /^\d{5,25}$/.test(String(v || ''));
export const isThreadsToken = (v) => /^[A-Za-z0-9_\-|.]{20,800}$/.test(String(v || ''));
export const isToken = (v) => /^[A-Za-z0-9_\-|.]{20,600}$/.test(String(v || ''));

/** A Graph API error, shortened and without the token, for the owner to read. */
function graphError(body, status) {
    const e = body && body.error;
    const msg = e && e.message ? String(e.message) : `HTTP ${status}`;
    return (e && e.code ? `(#${e.code}) ` : '') + msg.replace(/access_token=[^&\s]+/gi, 'access_token=…').slice(0, 200);
}

async function graph(path, params, token, fetchImpl = fetch) {
    const url = `${GRAPH}/${path}?${new URLSearchParams(params)}`;
    const res = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } }); // header, not the URL, so the token never appears in a log of the address
    return readGraph(res);
}

/** Threads takes the token as the access_token parameter (its documented form). It is only ever sent from the server, and graphError strips it from any message. */
async function threadsGraph(path, params, token, fetchImpl = fetch) {
    const res = await fetchImpl(`${THREADS}/${path}?${new URLSearchParams({ ...params, access_token: token })}`);
    return readGraph(res);
}

async function readGraph(res) {
    let body = null;
    try { body = await res.json(); } catch { /* not JSON */ }
    if (!res.ok || (body && body.error)) throw new Error(graphError(body, res.status));
    return body || {};
}

/** Checks a Page ID and token before anything is stored. Returns { id, name } or throws an Error with a plain message. */
export async function verifyPage(pageId, token, fetchImpl = fetch) {
    const b = await graph(pageId, { fields: 'id,name' }, token, fetchImpl);
    if (!b.id || String(b.id) !== String(pageId)) throw new Error('That token does not belong to that Page.');
    return { id: String(b.id), name: String(b.name || '').slice(0, 120) };
}

/** Checks a Threads token before anything is stored. The profile is found from the token itself (/me). Returns { id, name: '@handle' }. */
export async function verifyThreads(token, fetchImpl = fetch) {
    const b = await threadsGraph('me', { fields: 'id,username' }, token, fetchImpl);
    if (!b.id) throw new Error('That token did not return a Threads profile.');
    return { id: String(b.id), name: b.username ? '@' + String(b.username).slice(0, 60) : '' };
}

/** Turns one Threads /mentions response into [{ objectId, text, url, ts }]. Posts with no text (media only) are skipped; no username is kept. */
export function extractThreads(body) {
    const out = [];
    for (const p of (body && Array.isArray(body.data) ? body.data : [])) {
        const text = minimise(p && p.text ? p.text : '');
        const ts = p && p.timestamp ? Math.floor(Date.parse(p.timestamp) / 1000) : NaN;
        if (!p || !p.id || !text || !Number.isFinite(ts)) continue;
        const url = typeof p.permalink === 'string' && /^https:\/\/(www\.)?threads\.(net|com)\//i.test(p.permalink) ? p.permalink.slice(0, 500) : null;
        out.push({ objectId: String(p.id), text, url, ts });
    }
    return out;
}

/** Turns one /tagged response into [{ objectId, text, url, ts }]. Items with no text (a photo with no caption) are skipped. */
export function extractTagged(body) {
    const out = [];
    for (const p of (body && Array.isArray(body.data) ? body.data : [])) {
        const text = minimise(p && (p.message || p.story) ? (p.message || p.story) : '');
        const ts = p && p.created_time ? Math.floor(Date.parse(p.created_time) / 1000) : NaN;
        if (!p || !p.id || !text || !Number.isFinite(ts)) continue;
        const url = typeof p.permalink_url === 'string' && /^https:\/\/(www\.|m\.)?facebook\.com\//i.test(p.permalink_url) ? p.permalink_url.slice(0, 500) : null;
        out.push({ objectId: String(p.id), text, url, ts });
    }
    return out;
}

/** Reads one connected Page now. Returns { added } and records the outcome (or the error) on the connection. */
export async function checkPage(env, page, fetchImpl = fetch) {
    const now = Math.floor(Date.now() / 1000);
    let added = 0;
    try {
        const token = await decryptSecret(env, page.token_enc);
        const platform = platformOf(page.platform);
        const mentions = platform === 'threads'
            ? extractThreads(await threadsGraph(`${page.page_id}/mentions`, { fields: 'id,text,timestamp,permalink', limit: String(PER_PAGE_LIMIT) }, token, fetchImpl))
            : extractTagged(await graph(`${page.page_id}/tagged`, { fields: 'id,message,story,created_time,permalink_url', limit: String(PER_PAGE_LIMIT) }, token, fetchImpl));
        const stmt = env.DB.prepare('INSERT OR IGNORE INTO fb_mentions (id, org_id, client_id, text, url, published_at, fetched_at, classified, platform) VALUES (?,?,?,?,?,?,?,0,?)');
        const rows = [];
        for (const m of mentions) {
            if (m.ts < now - RETENTION_DAYS * 86400) continue;
            rows.push(stmt.bind(await sha256(`${platform === 'threads' ? 'th' : 'fb'}:${page.page_id}:${m.objectId}`), page.org_id, page.client_id, m.text, m.url, m.ts, now, platform));
        }
        if (rows.length) {
            const res = await env.DB.batch(rows);
            added = res.reduce((n, r) => n + (r.meta && r.meta.changes ? r.meta.changes : 0), 0);
        }
        await env.DB.prepare('UPDATE fb_pages SET last_checked_at = ?, last_error = NULL, mention_count = mention_count + ? WHERE id = ? AND org_id = ?').bind(now, added, page.id, page.org_id).run();
        return { added };
    } catch (e) {
        const msg = String((e && e.message) || 'Could not read the Page.').slice(0, 200);
        await env.DB.prepare('UPDATE fb_pages SET last_checked_at = ?, last_error = ? WHERE id = ? AND org_id = ?').bind(now, msg, page.id, page.org_id).run();
        return { added: 0, error: msg };
    }
}

/** The scheduled run: reads every connected Page that is included in coverage and was last read more than the cooldown ago. */
export async function pullFacebook(env, fetchImpl = fetch) {
    if (!facebookConfigured(env)) return { pages: 0, added: 0 };
    const now = Math.floor(Date.now() / 1000);
    const { results } = await env.DB.prepare('SELECT id, org_id, client_id, page_id, platform, token_enc FROM fb_pages WHERE include_in_coverage = 1 AND (last_checked_at IS NULL OR last_checked_at < ?) LIMIT 50').bind(now - COOLDOWN_SECONDS).all();
    let added = 0;
    for (const page of results) {
        const r = await checkPage(env, page, fetchImpl);
        added += r.added;
        if (r.added) await audit(env, { orgId: page.org_id, actor: 'facebook', action: 'fb.ingest', target: page.id, detail: `${r.added} mention(s) stored` });
    }
    return { pages: results.length, added };
}

/** Deletes mentions past retention. */
export async function purgeFacebook(env) {
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare('DELETE FROM fb_mentions WHERE published_at < ?').bind(now - RETENTION_DAYS * 86400).run();
}

const TAG_BATCH = 12, MAX_TAG_PER_RUN = 48;

/** AI-tags the newest untagged mentions (sector, sentiment, audience, risk flag) through the same classifier as the other channels. */
export async function tagFacebook(env) {
    if (!env.AI) return { tagged: 0 };
    const { results } = await env.DB.prepare('SELECT id, text FROM fb_mentions WHERE classified = 0 ORDER BY published_at DESC LIMIT ?').bind(MAX_TAG_PER_RUN).all();
    const update = env.DB.prepare('UPDATE fb_mentions SET sector = ?, sentiment = ?, audience = ?, risk = ?, risk_conf = ?, classified = 1 WHERE id = ?');
    let tagged = 0;
    for (let i = 0; i < results.length; i += TAG_BATCH) {
        const batch = results.slice(i, i + TAG_BATCH);
        try {
            const tags = await classify(env, batch, 'Facebook and Threads posts and comments that mention a company');
            await env.DB.batch(batch.map((m, j) => update.bind(tags[j].sector, tags[j].sentiment, tags[j].audience, tags[j].risk, tags[j].riskConf, m.id)));
            tagged += batch.length;
        } catch (e) {
            console.error('facebook classify failed', e && e.message);
        }
    }
    return { tagged };
}

export { encryptSecret };
