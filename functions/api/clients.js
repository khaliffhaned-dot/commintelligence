import { json, SECTORS } from '../_lib/intel.js';
import { requireOwner } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';
import { clientLimit } from '../_lib/plans.js';
import { normalizeWatchlist, parseStored } from '../_lib/watchlist.js';
import { normalizeWebsite } from '../_lib/site.js';
import { STATE_NAMES } from '../_lib/states.js';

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

const row = (r) => ({ id: r.id, name: r.name, industry: r.industry || '', homeState: r.home_state || null, website: r.website || null, logoUrl: r.logo_data_url || undefined, watchlist: parseStored(r.watchlist), createdAt: r.created_at, updatedAt: r.updated_at });

const planLimitError = (limit) => `Your plan allows ${limit} client${limit === 1 ? '' : 's'}. Remove one or upgrade your plan to add more.`;

// GET    /api/clients                    -> this organisation's clients
// POST   /api/clients  { name, website, industry, logoUrl?, watchlist? } -> add one. The full website address and the industry
//                                                                    are required (the browser detects the industry from the site).
//                                                                    The industry must be one of the platform's sectors.
// POST   /api/clients  { import: [{ name, industry?, logoUrl? }] } -> add several (skips names already present); used to move
//                                                                    clients saved in a browser into the organisation
// PATCH  /api/clients?id=...  { name?, industry?, logoUrl?, watchlist?, expectedUpdatedAt? } -> edit (logoUrl: null removes the logo;
//                                                                    watchlist: null clears it, see _lib/watchlist.js). When
//                                                                    expectedUpdatedAt is sent and the client has changed since, the edit is
//                                                                    refused with 409 { code: 'conflict' } so nobody silently overwrites a colleague.
// DELETE /api/clients?id=...                                    -> owner only. Removes the client and everything that belongs to it, atomically.
// Creating, importing, editing and deleting are all written to the audit log.
export async function onRequestGet({ env, data }) {
    const { results } = await env.DB.prepare('SELECT * FROM clients WHERE org_id = ? ORDER BY name COLLATE NOCASE LIMIT ?').bind(data.auth.org.id, MAX_CLIENTS).all();
    return json({ clients: results.map(row), canDelete: data.auth.role === 'owner', max: Math.min(MAX_CLIENTS, clientLimit(data.auth.org)) }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const now = Math.floor(Date.now() / 1000);
    const limit = Math.min(MAX_CLIENTS, clientLimit(data.auth.org));

    const existing = await env.DB.prepare('SELECT name, website FROM clients WHERE org_id = ?').bind(orgId).all();
    const names = new Set(existing.results.map((r) => r.name.toLowerCase()));
    const sites = new Set(existing.results.map((r) => r.website).filter(Boolean));

    // `strict` is a single new client: the website and industry are required. Imported browser-saved clients predate both,
    // so they are accepted without them (a website is checked if one is present).
    const insert = async (item, strict) => {
        const name = clip(item && item.name, 120), industry = clip(item && item.industry, 80);
        if (!name) return { error: 'Enter the client name.' };
        if (names.has(name.toLowerCase())) return { error: 'You already have a client with that name.', duplicate: true };
        if (names.size >= limit) return { error: planLimitError(limit), planLimit: true };
        let website = null;
        if (strict || (item && item.website)) {
            const w = normalizeWebsite(item && item.website);
            if (w.error) return { error: w.error };
            if (sites.has(w.url)) return { error: 'You already have a client with that website.', duplicate: true };
            website = w.url;
        }
        if (strict && !industry) return { error: 'Choose the client\'s industry.' };
        if (strict && !SECTORS.includes(industry)) return { error: 'Choose the industry from the list.' };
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
        try {
            await env.DB.prepare('INSERT INTO clients (id, org_id, name, industry, website, logo_data_url, watchlist, home_state, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
                .bind(id, orgId, name, industry || null, website, logo.value, watchlist, st.value, data.auth.user.id, now, now).run();
        } catch (e) {
            // Two people adding the same client at the same moment: the database's unique indexes decide, not the check above.
            if (/UNIQUE/i.test(String(e && e.message))) return { error: 'You already have a client with that name or website.', duplicate: true };
            throw e;
        }
        names.add(name.toLowerCase());
        if (website) sites.add(website);
        return { id, name };
    };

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
    const orgId = data.auth.org.id;
    const cur = await env.DB.prepare('SELECT * FROM clients WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!cur) return json({ error: 'Not found.' }, 404);

    // Optimistic concurrency: refuse the edit if the client changed after the caller loaded it.
    if (b.expectedUpdatedAt !== undefined && b.expectedUpdatedAt !== null && Number(b.expectedUpdatedAt) !== cur.updated_at) {
        return json({ error: 'Someone else changed this client while you were editing. Reload it and try again.', code: 'conflict', current: row(cur) }, 409);
    }

    const name = b.name !== undefined ? clip(b.name, 120) : cur.name;
    const industry = b.industry !== undefined ? clip(b.industry, 80) : cur.industry;
    if (!name) return json({ error: 'Enter the client name.' }, 400);
    // A changed industry must come from the platform's sector list. An unchanged legacy value is left alone.
    if (b.industry !== undefined && industry !== cur.industry && industry && !SECTORS.includes(industry)) return json({ error: 'Choose the industry from the list.' }, 400);
    if (name.toLowerCase() !== cur.name.toLowerCase()) {
        const dup = await env.DB.prepare('SELECT id FROM clients WHERE org_id = ? AND LOWER(name) = ? AND id != ?').bind(orgId, name.toLowerCase(), id).first();
        if (dup) return json({ error: 'You already have a client with that name.' }, 409);
    }
    let logo = cur.logo_data_url;
    if (b.logoUrl !== undefined) {
        const l = cleanLogo(b.logoUrl);
        if (l.error) return json({ error: l.error }, 400);
        logo = l.value;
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
    const nextUpdated = Math.max(Math.floor(Date.now() / 1000), cur.updated_at + 1); // always moves forward, even for two edits in one second
    try {
        // `updated_at = ?` in the WHERE makes the write itself conditional, so two simultaneous edits cannot both win.
        const res = await env.DB.prepare('UPDATE clients SET name = ?, industry = ?, website = ?, logo_data_url = ?, watchlist = ?, home_state = ?, updated_at = ? WHERE id = ? AND org_id = ? AND updated_at = ?')
            .bind(name, industry || null, website, logo, watchlist, homeState, nextUpdated, id, orgId, cur.updated_at).run();
        if (!res.meta || res.meta.changes !== 1) {
            const fresh = await env.DB.prepare('SELECT * FROM clients WHERE id = ? AND org_id = ?').bind(id, orgId).first();
            return json({ error: 'Someone else changed this client while you were editing. Reload it and try again.', code: 'conflict', current: fresh ? row(fresh) : null }, 409);
        }
    } catch (e) {
        if (/UNIQUE/i.test(String(e && e.message))) return json({ error: 'You already have a client with that name or website.' }, 409);
        throw e;
    }
    // Client settings changes are audited by field name (never by value, which could be a logo or the watchlist), except the home state.
    const changed = [['name', name !== cur.name], ['industry', (industry || null) !== (cur.industry || null)], ['website', website !== cur.website], ['logo', logo !== cur.logo_data_url], ['watchlist', watchlist !== cur.watchlist], ['homeState', homeState !== cur.home_state]].filter(([, c]) => c).map(([k]) => k);
    if (changed.length) await auditAs(env, data, request, 'client.update', cur.name, changed.join(', ') + (changed.includes('homeState') ? ` (home state: ${cur.home_state || 'none'} -> ${homeState || 'none'})` : ''));
    return json({ ok: true, updatedAt: nextUpdated });
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    const orgId = data.auth.org.id;
    const gone = await env.DB.prepare('SELECT name FROM clients WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!gone) return json({ error: 'Not found.' }, 404);
    // One atomic batch: the client and everything that belongs to it go together or not at all. This includes the client's WhatsApp
    // connection and stored messages (otherwise their text would outlive the client and the connection would keep collecting).
    // Pitches stay, just no longer tied to a client.
    await env.DB.batch([
        env.DB.prepare('DELETE FROM indicator_values WHERE org_id = ? AND indicator_id IN (SELECT id FROM indicators WHERE org_id = ? AND client_id = ?)').bind(orgId, orgId, id),
        env.DB.prepare('DELETE FROM indicators WHERE org_id = ? AND client_id = ?').bind(orgId, id),
        env.DB.prepare('DELETE FROM objectives WHERE org_id = ? AND client_id = ?').bind(orgId, id),
        env.DB.prepare('DELETE FROM wa_messages WHERE org_id = ? AND client_id = ?').bind(orgId, id),
        env.DB.prepare('DELETE FROM wa_connections WHERE org_id = ? AND client_id = ?').bind(orgId, id),
        env.DB.prepare('UPDATE pitches SET client_id = NULL WHERE org_id = ? AND client_id = ?').bind(orgId, id),
        env.DB.prepare('DELETE FROM clients WHERE id = ? AND org_id = ?').bind(id, orgId),
    ]);
    await auditAs(env, data, request, 'client.delete', gone.name);
    return json({ ok: true });
}
