import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { requireOwner } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';
import { clientScope, loadClient, canAccessClientId } from '../_lib/clientaccess.js';
import { facebookConfigured, isPageId, isToken, isThreadsToken, verifyPage, verifyThreads, checkPage, encryptSecret, platformOf, RETENTION_DAYS, MAX_PAGES } from '../_lib/facebook.js';

const PAGE = 50;

// One route serves both Meta channels: add ?platform=threads for a client's Threads profile (default: facebook).
//   Threads connects with the token alone: POST { clientId, accessToken } and the profile is read from the token.
// GET    /api/facebook                          -> connected Pages of this organisation (never the token) + whether the site can store tokens
// GET    /api/facebook?mentions=1&clientId=&before=<unix>&limit=  -> stored mentions, newest first (only Pages included in coverage)
// POST   /api/facebook { clientId, pageId, accessToken }          -> owner only. Checks the Page and token with Meta, then stores the token encrypted.
// POST   /api/facebook?check=<id>                                 -> owner only. Reads that Page now.
// PATCH  /api/facebook?id=  { includeInCoverage? }                -> owner only. Switching off also stops reading the Page.
// DELETE /api/facebook?id=                                        -> owner only. Removes the connection, the token and the stored mentions.
export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id;
    const u = new URL(request.url);
    const platform = platformOf(u.searchParams.get('platform'));

    if (u.searchParams.get('mentions')) {
        const limit = Math.min(Math.max(parseInt(u.searchParams.get('limit') || String(PAGE), 10) || PAGE, 1), 100);
        const before = parseInt(u.searchParams.get('before') || '', 10);
        const clientId = u.searchParams.get('clientId');
        const args = [orgId, platform];
        let where = 'm.platform = ? AND EXISTS (SELECT 1 FROM fb_pages p WHERE p.org_id = m.org_id AND p.client_id = m.client_id AND p.platform = m.platform AND p.include_in_coverage = 1)';
        if (clientId) { where += ' AND m.client_id = ?'; args.push(clientId); }
        const sc = clientScope(data.auth, 'm.client_id');
        where += ` AND ${sc.clause}`; args.push(...sc.args);
        if (Number.isFinite(before)) { where += ' AND m.published_at < ?'; args.push(before); }
        const { results } = await env.DB.prepare(
            `SELECT m.id, m.client_id AS clientId, m.text, m.url, m.published_at AS publishedAt, m.sector, m.sentiment, m.audience, m.risk, m.risk_conf AS riskConf, m.classified
             FROM fb_mentions m WHERE m.org_id = ? AND ${where} ORDER BY m.published_at DESC LIMIT ?`,
        ).bind(...args, limit).all();
        return json({ items: results, retentionDays: RETENTION_DAYS, minConf: data.auth.org.riskMinConf ?? 60 }, 200, { 'Cache-Control': 'no-store' });
    }

    const sc2 = clientScope(data.auth, 'p.client_id');
    const { results } = await env.DB.prepare(
        `SELECT p.id, p.client_id AS clientId, cl.name AS clientName, p.page_id AS pageId, p.page_name AS pageName, p.include_in_coverage AS includeInCoverage,
                p.mention_count AS mentionCount, p.last_checked_at AS lastCheckedAt, p.last_error AS lastError, p.created_at AS createdAt
         FROM fb_pages p LEFT JOIN clients cl ON cl.id = p.client_id AND cl.org_id = p.org_id
         WHERE p.org_id = ? AND p.platform = ? AND ${sc2.clause} ORDER BY p.created_at DESC LIMIT ?`,
    ).bind(orgId, platform, ...sc2.args, MAX_PAGES).all();
    return json({
        pages: results.map((r) => ({ ...r, includeInCoverage: !!r.includeInCoverage })),
        serverConfigured: facebookConfigured(env), canManage: data.auth.role === 'owner', retentionDays: RETENTION_DAYS,
    }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    if (!facebookConfigured(env)) return json({ error: 'Facebook monitoring is not switched on for this site yet. The operator needs to set MFA_ENCRYPTION_KEY (32 or more characters) so tokens can be stored encrypted.' }, 503);
    const orgId = data.auth.org.id;
    const u = new URL(request.url);
    const platform = platformOf(u.searchParams.get('platform'));

    const checkId = u.searchParams.get('check');
    if (checkId) {
        if (!(await allowAttempt(env, `fb-check:${orgId}`, 20, 3600))) return json({ error: 'Too many checks. Try again later.' }, 429);
        const page = await env.DB.prepare('SELECT id, org_id, client_id, page_id, platform, token_enc FROM fb_pages WHERE id = ? AND org_id = ?').bind(checkId, orgId).first();
        if (!page || !(await canAccessClientId(env, data.auth, page.client_id))) return json({ error: 'Not found.' }, 404);
        const r = await checkPage(env, page);
        return r.error ? json({ error: `Facebook said: ${r.error}` }, 502) : json({ ok: true, added: r.added });
    }

    if (!(await allowAttempt(env, `fb-connect:${orgId}`, 10, 3600))) return json({ error: 'Too many attempts. Try again later.' }, 429);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    let pageId = String(b.pageId ?? '').trim();
    const token = String(b.accessToken ?? '').trim();
    if (platform === 'facebook' && !isPageId(pageId)) return json({ error: 'Enter the Facebook Page ID (digits only).' }, 400);
    if (!(platform === 'threads' ? isThreadsToken(token) : isToken(token))) return json({ error: platform === 'threads' ? 'Paste the Threads access token exactly as Meta gave it.' : 'Paste the Page access token exactly as Meta gave it.' }, 400);
    const client = await loadClient(env, data.auth, b.clientId, { columns: 'id, name' });
    if (!client) return json({ error: 'Choose one of your clients.' }, 400);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM fb_pages WHERE org_id = ?').bind(orgId).first();
    if (n.n >= MAX_PAGES) return json({ error: `Limit of ${MAX_PAGES} Facebook Pages reached.` }, 400);

    let page;
    try { page = platform === 'threads' ? await verifyThreads(token) : await verifyPage(pageId, token); } catch (e) { return json({ error: `${platform === 'threads' ? 'Threads' : 'Facebook'} did not accept that ${platform === 'threads' ? 'token' : 'Page and token'}: ${e.message}` }, 400); }
    pageId = page.id;

    const id = crypto.randomUUID(), now = Math.floor(Date.now() / 1000);
    try {
        await env.DB.prepare('INSERT INTO fb_pages (id, org_id, client_id, page_id, page_name, token_enc, created_by, created_at, platform) VALUES (?,?,?,?,?,?,?,?,?)')
            .bind(id, orgId, client.id, page.id, page.name || null, await encryptSecret(env, token), data.auth.user.id, now, platform).run();
    } catch (e) {
        if (/UNIQUE/i.test(String(e && e.message))) return json({ error: platform === 'threads' ? 'That Threads profile is already connected for your organisation.' : 'That Page is already connected for your organisation.' }, 409);
        throw e;
    }
    await auditAs(env, data, request, 'fb.connect', client.name, `${platform} id ending ${page.id.slice(-4)}`);
    return json({ ok: true, id, pageName: page.name });
}

export async function onRequestPatch({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const cur = await env.DB.prepare('SELECT include_in_coverage, client_id FROM fb_pages WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!cur || !(await canAccessClientId(env, data.auth, cur.client_id))) return json({ error: 'Not found.' }, 404);
    const include = b.includeInCoverage === undefined ? cur.include_in_coverage : (b.includeInCoverage ? 1 : 0);
    await env.DB.prepare('UPDATE fb_pages SET include_in_coverage = ? WHERE id = ? AND org_id = ?').bind(include, id, orgId).run();
    if (include !== cur.include_in_coverage) await auditAs(env, data, request, 'fb.coverage', id, include ? 'included in coverage' : 'excluded from coverage');
    return json({ ok: true });
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    const orgId = data.auth.org.id;
    const cur = await env.DB.prepare('SELECT client_id, platform FROM fb_pages WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!cur || !(await canAccessClientId(env, data.auth, cur.client_id))) return json({ error: 'Not found.' }, 404);
    await env.DB.batch([
        env.DB.prepare('DELETE FROM fb_mentions WHERE org_id = ? AND client_id = ? AND platform = ?').bind(orgId, cur.client_id, cur.platform),
        env.DB.prepare('DELETE FROM fb_pages WHERE id = ? AND org_id = ?').bind(id, orgId),
    ]);
    await auditAs(env, data, request, 'fb.disconnect', id, 'connection, token and stored mentions deleted');
    return json({ ok: true });
}
