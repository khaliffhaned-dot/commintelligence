import { json } from '../_lib/intel.js';
import { CLIENT_INDUSTRIES } from '../_lib/industries.js';
import { requireOwner } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';
import { clientLimit } from '../_lib/plans.js';
import { normalizeWatchlist, parseStored } from '../_lib/watchlist.js';
import { normalizeWebsite } from '../_lib/site.js';
import { STATE_NAMES } from '../_lib/states.js';
import { parseCsv, MAX_CSV_CHARS } from '../_lib/csv.js';
import { loadClient } from '../_lib/clientaccess.js';
import { LOGO_PATH, RETENTION_DAYS_ARCHIVED, logoUrlFor, putLogo, removeLogo, clientDeleteStatements } from '../_lib/clientstore.js';

const MAX_CLIENTS = 100;       // hard ceiling per organisation; the plan's own cap (plans.js) applies below it
const MAX_LOGO_CHARS = 150000; // about 110 KB of image: logos are shrunk in the browser before upload
const LOGO_PATTERN = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Only a small inline image is accepted. External addresses and other schemes are refused (they could track viewers or run script). */
function cleanLogo(v) {
    if (v === null || v === undefined || v === '') return { value: null };
    if (typeof v !== 'string' || v.length > MAX_LOGO_CHARS || !LOGO_PATTERN.test(v)) return { error: 'The logo must be a small PNG, JPEG, WebP or GIF image (under about 100 KB).' };
    return { value: v };
}

/** null / '' clears the home state; otherwise it must be one of the 16 states and federal territories. */
function cleanState(v) {
    if (v === null || v === undefined || v === '') return { value: null };
    return STATE_NAMES.includes(v) ? { value: v } : { error: 'Choose one of the Malaysian states or federal territories.' };
}

const row = (r, accessIds = null) => ({
    id: r.id, name: r.name, industry: r.industry || '', homeState: r.home_state || null, website: r.website || null,
    logoUrl: logoUrlFor(r), watchlist: parseStored(r.watchlist), createdAt: r.created_at, updatedAt: r.updated_at,
    restricted: !!r.restricted, ...(accessIds ? { accessUserIds: accessIds } : {}),
    ...(r.archived_at ? { archivedAt: r.archived_at, purgeAt: r.archived_at + RETENTION_DAYS_ARCHIVED * 86400 } : {}),
});

const planLimitError = (limit) => `Your plan allows ${limit} client${limit === 1 ? '' : 's'}. Archive one or upgrade your plan to add more.`;

// Spreadsheet programs run text that starts with = + - @ as a formula, so exported text cells are neutralised.
const csvCell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

// GET    /api/clients[?q=&limit=&offset=]  -> the clients this person may see (active ones), with { total, max }
// GET    /api/clients?archived=1           -> owner only: archived clients, each with the date it will be permanently deleted
// GET    /api/clients?format=csv           -> the visible active clients as a CSV file (audited)
// POST   /api/clients  { name, website, industry, logoUrl?, watchlist? } -> add one (website and a sector-list industry required)
// POST   /api/clients  { csv, dryRun? }    -> add many from CSV (columns: name, website, industry, home_state, include_terms, exclude_terms).
//                                            dryRun:true validates every row and saves nothing. The plan's client cap applies.
// POST   /api/clients  { import: [{ name, industry?, logoUrl? }] } -> the one-off move of browser-saved clients into the organisation
// PATCH  /api/clients?id=...  { name?, industry?, website?, homeState?, logoUrl?, watchlist?, expectedUpdatedAt? } -> edit. A stale
//                                            expectedUpdatedAt is refused with 409 { code: 'conflict' }.
//        owner only fields: { archived: false } restores an archived client; { restricted, accessUserIds } controls who can see it.
// DELETE /api/clients?id=...               -> owner only. ARCHIVES the client (hidden, collection paused, restorable for 30 days).
// DELETE /api/clients?id=...&permanent=1   -> owner only. Permanently deletes an ARCHIVED client and everything that belongs to it, atomically.
// Creating, importing, exporting, editing, access changes, archiving, restoring and deleting are all written to the audit log.

const scopeSql = (auth) => (auth.role === 'owner'
    ? { clause: '1 = 1', args: [] }
    : { clause: '(restricted = 0 OR id IN (SELECT client_id FROM client_access WHERE org_id = ? AND user_id = ?))', args: [auth.org.id, auth.user.id] });

export async function onRequestGet({ request, env, data }) {
    const { auth } = data;
    const orgId = auth.org.id;
    const u = new URL(request.url);
    const archived = u.searchParams.get('archived') === '1';
    if (archived && auth.role !== 'owner') return json({ error: 'Only an organisation owner can see archived clients.' }, 403);
    const limit = Math.min(MAX_CLIENTS, Math.max(1, parseInt(u.searchParams.get('limit') || String(MAX_CLIENTS), 10) || MAX_CLIENTS));
    const offset = Math.max(0, parseInt(u.searchParams.get('offset') || '0', 10) || 0);
    // Escape LIKE wildcards so a % or _ typed by a person is searched for literally. 24 characters keeps the pattern inside D1's 50-byte limit.
    const search = clip(u.searchParams.get('q'), 24).toLowerCase().replace(/[\\%_]/g, (c) => '\\' + c);
    const sc = scopeSql(auth);
    const where = `org_id = ? AND archived_at IS ${archived ? 'NOT NULL' : 'NULL'} AND ${sc.clause}${search ? " AND LOWER(name) LIKE ? ESCAPE '\\'" : ''}`;
    const args = [orgId, ...sc.args, ...(search ? [`%${search}%`] : [])];

    if (u.searchParams.get('format') === 'csv') {
        const { results } = await env.DB.prepare(`SELECT * FROM clients WHERE ${where} ORDER BY name COLLATE NOCASE LIMIT ?`).bind(...args, MAX_CLIENTS).all();
        const head = ['name', 'website', 'industry', 'home_state', 'include_terms', 'exclude_terms'];
        const lines = [head.join(',')].concat(results.map((r) => {
            const wl = parseStored(r.watchlist) || {};
            return [r.name, r.website || '', r.industry || '', r.home_state || '', (wl.include || []).join('; '), (wl.exclude || []).join('; ')].map(csvCell).join(',');
        }));
        await auditAs(env, data, request, 'client.export', null, `${results.length} clients`);
        return new Response('﻿' + lines.join('\r\n') + '\r\n', { headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="clients-${new Date().toISOString().slice(0, 10)}.csv"`,
            'Cache-Control': 'no-store',
        } });
    }

    const { results } = await env.DB.prepare(`SELECT * FROM clients WHERE ${where} ORDER BY name COLLATE NOCASE LIMIT ? OFFSET ?`).bind(...args, limit, offset).all();
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM clients WHERE ${where}`).bind(...args).first()).n;
    let access = null;
    if (auth.role === 'owner' && results.some((r) => r.restricted)) {
        const rows = (await env.DB.prepare('SELECT client_id, user_id FROM client_access WHERE org_id = ?').bind(orgId).all()).results;
        access = {};
        for (const a of rows) (access[a.client_id] ??= []).push(a.user_id);
    }
    return json({
        clients: results.map((r) => row(r, access ? (access[r.id] || []) : null)), total, limit, offset,
        canDelete: auth.role === 'owner', max: Math.min(MAX_CLIENTS, clientLimit(auth.org)), retentionDays: RETENTION_DAYS_ARCHIVED,
    }, 200, { 'Cache-Control': 'no-store' });
}

/** Turns one CSV row (object keyed by header) into the item the insert function takes. */
function csvItem(r) {
    const split = (s) => String(s || '').split(/[;|]/).map((t) => t.trim()).filter(Boolean);
    const include = split(r.include_terms);
    return {
        name: r.name, website: r.website, industry: r.industry, homeState: r.home_state || null,
        ...(include.length ? { watchlist: { include, exclude: split(r.exclude_terms), competitors: [] } } : {}),
    };
}

export async function onRequestPost({ request, env, data }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const { auth } = data;
    const orgId = auth.org.id;
    const now = Math.floor(Date.now() / 1000);
    const limit = Math.min(MAX_CLIENTS, clientLimit(auth.org));

    // Names and websites are unique across active AND archived clients (an archived client still holds its name until it is deleted).
    const existing = await env.DB.prepare('SELECT name, website, archived_at FROM clients WHERE org_id = ?').bind(orgId).all();
    const names = new Set(existing.results.map((r) => r.name.toLowerCase()));
    const archivedNames = new Set(existing.results.filter((r) => r.archived_at).map((r) => r.name.toLowerCase()));
    const sites = new Set(existing.results.map((r) => r.website).filter(Boolean));
    let active = existing.results.filter((r) => !r.archived_at).length;

    // `strict` is a new client: the website and a sector-list industry are required. Browser-saved clients predate both, so the
    // one-off import accepts them without. `dry` validates and counts but saves nothing.
    const insert = async (item, strict, dry = false) => {
        const name = clip(item && item.name, 120), industry = clip(item && item.industry, 80);
        if (!name) return { error: 'Enter the client name.' };
        if (names.has(name.toLowerCase())) return { error: archivedNames.has(name.toLowerCase()) ? 'An archived client has that name. Restore it instead.' : 'You already have a client with that name.', duplicate: true };
        if (active >= limit) return { error: planLimitError(limit), planLimit: true };
        let website = null;
        if (strict || (item && item.website)) {
            const w = normalizeWebsite(item && item.website);
            if (w.error) return { error: w.error };
            if (sites.has(w.url)) return { error: 'You already have a client with that website.', duplicate: true };
            website = w.url;
        }
        if (strict && !industry) return { error: 'Choose the client\'s industry.' };
        if (strict && !CLIENT_INDUSTRIES.includes(industry)) return { error: 'Choose the industry from the list.' };
        const logo = cleanLogo(item && item.logoUrl);
        if (logo.error) return { error: logo.error };
        let watchlist = null;
        if (item && item.watchlist !== undefined && item.watchlist !== null) {
            const wl = normalizeWatchlist(item.watchlist);
            if (wl.error) return { error: wl.error };
            watchlist = JSON.stringify(wl.value);
        }
        const st = cleanState(item && item.homeState);
        if (st.error) return { error: st.error };
        const id = crypto.randomUUID();
        if (!dry) {
            let key = null;
            if (logo.value) { try { key = await putLogo(env, orgId, id, logo.value); } catch (e) { console.error('logo store failed', e && e.message); key = null; } }
            try {
                await env.DB.prepare('INSERT INTO clients (id, org_id, name, industry, website, logo_data_url, logo_key, watchlist, home_state, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
                    .bind(id, orgId, name, industry || null, website, key ? null : logo.value, key, watchlist, st.value, auth.user.id, now, now).run();
            } catch (e) {
                await removeLogo(env, key);
                // Two people adding the same client at the same moment: the database's unique indexes decide, not the check above.
                if (/UNIQUE/i.test(String(e && e.message))) return { error: 'You already have a client with that name or website.', duplicate: true };
                throw e;
            }
        }
        names.add(name.toLowerCase());
        if (website) sites.add(website);
        active++;
        return { id, name };
    };

    if (typeof b.csv === 'string') {
        if (b.csv.length > MAX_CSV_CHARS) return json({ error: 'That file is too large.' }, 413);
        const parsed = parseCsv(b.csv);
        if (parsed.error) return json({ error: parsed.error }, 400);
        const header = parsed.rows[0].map((h) => String(h).trim().toLowerCase().replace(/[\s-]+/g, '_'));
        if (!header.includes('name')) return json({ error: 'The first row must be a header with at least a "name" column (also: website, industry, home_state, include_terms, exclude_terms).' }, 400);
        const body = parsed.rows.slice(1);
        if (!body.length) return json({ error: 'The file has a header but no clients.' }, 400);
        if (body.length > MAX_CLIENTS) return json({ error: `Import at most ${MAX_CLIENTS} clients at once.` }, 400);
        const dry = b.dryRun === true;
        const results = [];
        for (let i = 0; i < body.length; i++) {
            const obj = Object.fromEntries(header.map((h, j) => [h, body[i][j]]));
            const r = await insert(csvItem(obj), true, dry);
            results.push({ row: i + 2, name: clip(obj.name, 120), ok: !!r.id, ...(r.error ? { error: r.error } : {}) });
        }
        const added = results.filter((r) => r.ok).length;
        if (!dry && added) await auditAs(env, data, request, 'client.import', null, `csv: ${added} added, ${results.length - added} rejected`);
        return json({ ok: true, dryRun: dry, added, rejected: results.length - added, results });
    }

    if (Array.isArray(b.import)) {
        if (b.import.length > MAX_CLIENTS) return json({ error: `Import at most ${MAX_CLIENTS} clients at once.` }, 400);
        const added = [];
        let skipped = 0, blockedByPlan = false;
        for (const item of b.import) {
            const r = await insert(item, false);
            if (r.id) added.push({ id: r.id, name: r.name }); else { skipped++; if (r.planLimit) blockedByPlan = true; }
        }
        if (added.length) await auditAs(env, data, request, 'client.import', null, `${added.length} added, ${skipped} skipped`);
        return json({ ok: true, added: added.length, skipped, ...(blockedByPlan ? { planLimit: limit } : {}) });
    }

    const r = await insert(b, true);
    if (r.error) return json({ error: r.error, ...(r.planLimit ? { code: 'plan_limit', metric: 'clients', limit } : {}) }, r.planLimit ? 402 : r.duplicate ? 409 : 400);
    await auditAs(env, data, request, 'client.create', r.name);
    return json({ ok: true, id: r.id });
}

export async function onRequestPatch({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const { auth } = data;
    const orgId = auth.org.id;
    const cur = await loadClient(env, auth, id, { columns: '*', allowArchived: true });
    if (!cur) return json({ error: 'Not found.' }, 404);

    // Owner-only controls: restoring an archived client, and who can see a restricted one.
    const wantsRestore = b.archived === false;
    const wantsAccess = b.restricted !== undefined || b.accessUserIds !== undefined;
    if (wantsRestore || wantsAccess) {
        const denied = requireOwner(data);
        if (denied) return denied;
    }
    if (cur.archived_at && !wantsRestore) return json({ error: 'This client is archived. Restore it to edit it.', code: 'archived' }, 409);

    // Optimistic concurrency: refuse the edit if the client changed after the caller loaded it.
    if (b.expectedUpdatedAt !== undefined && b.expectedUpdatedAt !== null && Number(b.expectedUpdatedAt) !== cur.updated_at) {
        return json({ error: 'Someone else changed this client while you were editing. Reload it and try again.', code: 'conflict', current: row(cur) }, 409);
    }

    if (wantsRestore && cur.archived_at) {
        const active = (await env.DB.prepare('SELECT COUNT(*) AS n FROM clients WHERE org_id = ? AND archived_at IS NULL').bind(orgId).first()).n;
        const limit = Math.min(MAX_CLIENTS, clientLimit(auth.org));
        if (active >= limit) return json({ error: planLimitError(limit), code: 'plan_limit', metric: 'clients', limit }, 402);
    }

    const name = b.name !== undefined ? clip(b.name, 120) : cur.name;
    const industry = b.industry !== undefined ? clip(b.industry, 80) : cur.industry;
    if (!name) return json({ error: 'Enter the client name.' }, 400);
    // A changed industry must come from the platform's sector list. An unchanged legacy value is left alone.
    if (b.industry !== undefined && industry !== cur.industry && industry && !CLIENT_INDUSTRIES.includes(industry)) return json({ error: 'Choose the industry from the list.' }, 400);
    if (name.toLowerCase() !== cur.name.toLowerCase()) {
        const dup = await env.DB.prepare('SELECT id FROM clients WHERE org_id = ? AND LOWER(name) = ? AND id != ?').bind(orgId, name.toLowerCase(), id).first();
        if (dup) return json({ error: 'You already have a client with that name.' }, 409);
    }

    // Logo: undefined keeps it; null/'' removes it; our own logo address means "unchanged" (the browser sends back what it was given).
    let logoData = cur.logo_data_url, logoKeyNext = cur.logo_key, newLogo = null, dropOldKey = null;
    if (b.logoUrl !== undefined && !(typeof b.logoUrl === 'string' && b.logoUrl.startsWith(LOGO_PATH))) {
        const l = cleanLogo(b.logoUrl);
        if (l.error) return json({ error: l.error }, 400);
        if (l.value === null) { dropOldKey = cur.logo_key; logoData = null; logoKeyNext = null; }
        else newLogo = l.value;
    }
    let watchlist = cur.watchlist;
    if (b.watchlist !== undefined) {
        const w = normalizeWatchlist(b.watchlist); // null clears the watchlist
        if (w.error) return json({ error: w.error }, 400);
        watchlist = w.value ? JSON.stringify(w.value) : null;
    }
    let website = cur.website;
    if (b.website !== undefined) {
        const w = normalizeWebsite(b.website); // a client always has a website once it has one: it cannot be cleared
        if (w.error) return json({ error: w.error }, 400);
        if (w.url !== cur.website) {
            const dup = await env.DB.prepare('SELECT id FROM clients WHERE org_id = ? AND website = ? AND id != ?').bind(orgId, w.url, id).first();
            if (dup) return json({ error: 'You already have a client with that website.' }, 409);
        }
        website = w.url;
    }
    let homeState = cur.home_state;
    if (b.homeState !== undefined) {
        const st = cleanState(b.homeState);
        if (st.error) return json({ error: st.error }, 400);
        homeState = st.value;
    }

    // Who can see it (owner only, checked above). People must belong to this organisation.
    let restricted = cur.restricted ? 1 : 0, accessIds = null;
    if (b.restricted !== undefined) restricted = b.restricted ? 1 : 0;
    if (b.accessUserIds !== undefined) {
        if (!Array.isArray(b.accessUserIds) || b.accessUserIds.length > 100) return json({ error: 'The list of people is not valid.' }, 400);
        const ids = [...new Set(b.accessUserIds.map(String))];
        if (ids.length) {
            const members = (await env.DB.prepare(`SELECT user_id FROM memberships WHERE org_id = ? AND user_id IN (${ids.map(() => '?').join(',')})`).bind(orgId, ...ids).all()).results.map((m) => m.user_id);
            if (members.length !== ids.length) return json({ error: 'Everyone on the list must be a member of your organisation.' }, 400);
        }
        accessIds = ids;
    }

    if (newLogo) {
        let key = null;
        try { key = await putLogo(env, orgId, id, newLogo); } catch (e) { console.error('logo store failed', e && e.message); }
        logoKeyNext = key; logoData = key ? null : newLogo;
    }

    const nextUpdated = Math.max(Math.floor(Date.now() / 1000), cur.updated_at + 1); // always moves forward, even for two edits in one second
    const archiveFields = wantsRestore ? ', archived_at = NULL, archived_by = NULL' : '';
    const statements = [
        // `updated_at = ?` in the WHERE makes the write itself conditional, so two simultaneous edits cannot both win.
        env.DB.prepare(`UPDATE clients SET name = ?, industry = ?, website = ?, logo_data_url = ?, logo_key = ?, watchlist = ?, home_state = ?, restricted = ?, updated_at = ?${archiveFields} WHERE id = ? AND org_id = ? AND updated_at = ?`)
            .bind(name, industry || null, website, logoData, logoKeyNext, watchlist, homeState, restricted, nextUpdated, id, orgId, cur.updated_at),
    ];
    if (accessIds) {
        // These only apply if the update above won (the client now carries OUR new version number), so a lost race changes nothing.
        const won = 'EXISTS (SELECT 1 FROM clients WHERE id = ? AND org_id = ? AND updated_at = ?)';
        statements.push(env.DB.prepare(`DELETE FROM client_access WHERE client_id = ? AND org_id = ? AND ${won}`).bind(id, orgId, id, orgId, nextUpdated));
        for (const uid of accessIds) {
            statements.push(env.DB.prepare(`INSERT INTO client_access (org_id, client_id, user_id) SELECT ?, ?, ? WHERE ${won}`).bind(orgId, id, uid, id, orgId, nextUpdated));
        }
    }
    try {
        const out = await env.DB.batch(statements);
        if (!out[0].meta || out[0].meta.changes !== 1) throw Object.assign(new Error('conflict'), { conflict: true });
    } catch (e) {
        if (e && e.conflict) {
            const fresh = await env.DB.prepare('SELECT * FROM clients WHERE id = ? AND org_id = ?').bind(id, orgId).first();
            return json({ error: 'Someone else changed this client while you were editing. Reload it and try again.', code: 'conflict', current: fresh ? row(fresh) : null }, 409);
        }
        if (/UNIQUE/i.test(String(e && e.message))) return json({ error: 'You already have a client with that name or website.' }, 409);
        throw e;
    }
    if (dropOldKey) await removeLogo(env, dropOldKey);

    // Client settings changes are audited by field name (never by value, which could be a logo or the watchlist), except the home state.
    if (wantsRestore && cur.archived_at) await auditAs(env, data, request, 'client.restore', cur.name);
    const changed = [['name', name !== cur.name], ['industry', (industry || null) !== (cur.industry || null)], ['website', website !== cur.website], ['logo', b.logoUrl !== undefined && !(typeof b.logoUrl === 'string' && b.logoUrl.startsWith(LOGO_PATH))], ['watchlist', watchlist !== cur.watchlist], ['homeState', homeState !== cur.home_state]].filter(([, c]) => c).map(([k]) => k);
    if (changed.length) await auditAs(env, data, request, 'client.update', cur.name, changed.join(', ') + (changed.includes('homeState') ? ` (home state: ${cur.home_state || 'none'} -> ${homeState || 'none'})` : ''));
    if (wantsAccess) await auditAs(env, data, request, 'client.access', cur.name, `restricted: ${restricted ? 'on' : 'off'}${accessIds ? `, people: ${accessIds.length}` : ''}`);
    return json({ ok: true, updatedAt: nextUpdated });
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const u = new URL(request.url);
    const id = u.searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    const { auth } = data;
    const orgId = auth.org.id;
    const cur = await loadClient(env, auth, id, { columns: 'id, name, logo_key, updated_at', allowArchived: true });
    if (!cur) return json({ error: 'Not found.' }, 404);

    if (u.searchParams.get('permanent') === '1') {
        if (!cur.archived_at) return json({ error: 'Archive the client first. Only archived clients can be deleted permanently.', code: 'not_archived' }, 409);
        // One atomic batch: the client and everything that belongs to it go together or not at all. This includes the client's WhatsApp
        // connection and stored messages. Pitches stay, just no longer tied to a client.
        await env.DB.batch(clientDeleteStatements(env, orgId, id));
        await removeLogo(env, cur.logo_key);
        await auditAs(env, data, request, 'client.delete', cur.name);
        return json({ ok: true, deleted: true });
    }

    if (cur.archived_at) return json({ ok: true, archived: true, alreadyArchived: true });
    const now = Math.floor(Date.now() / 1000);
    // Archiving hides the client everywhere and pauses its WhatsApp collection (the owner re-enables that after restoring).
    await env.DB.batch([
        env.DB.prepare('UPDATE clients SET archived_at = ?, archived_by = ?, updated_at = ? WHERE id = ? AND org_id = ?').bind(now, auth.user.email, Math.max(now, cur.updated_at + 1), id, orgId),
        env.DB.prepare('UPDATE wa_connections SET include_in_coverage = 0 WHERE org_id = ? AND client_id = ?').bind(orgId, id),
        env.DB.prepare('UPDATE fb_pages SET include_in_coverage = 0 WHERE org_id = ? AND client_id = ?').bind(orgId, id),
    ]);
    await auditAs(env, data, request, 'client.archive', cur.name);
    return json({ ok: true, archived: true, purgeAt: now + RETENTION_DAYS_ARCHIVED * 86400 });
}
