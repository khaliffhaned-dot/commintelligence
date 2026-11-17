import { json } from '../_lib/intel.js';
import { requireOwner } from '../_lib/roles.js';
import { normalizeWatchlist, parseStored } from '../_lib/watchlist.js';

const MAX_CLIENTS = 100;       // per organisation
const MAX_LOGO_CHARS = 150000; // about 110 KB of image: logos are shrunk in the browser before upload
const LOGO_PATTERN = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Only a small inline image is accepted. External addresses and other schemes are refused (they could track viewers or run script). */
function cleanLogo(v) {
    if (v === null || v === undefined || v === '') return { value: null };
    if (typeof v !== 'string' || v.length > MAX_LOGO_CHARS || !LOGO_PATTERN.test(v)) return { error: 'The logo must be a small PNG, JPEG, WebP or GIF image (under about 100 KB).' };
    return { value: v };
}

const row = (r) => ({ id: r.id, name: r.name, industry: r.industry || '', logoUrl: r.logo_data_url || undefined, watchlist: parseStored(r.watchlist), createdAt: r.created_at });

// GET    /api/clients                    -> this organisation's clients
// POST   /api/clients  { name, industry?, logoUrl? }            -> add one
// POST   /api/clients  { import: [{ name, industry?, logoUrl? }] } -> add several (skips names already present); used to move
//                                                                    clients saved in a browser into the organisation
// PATCH  /api/clients?id=...  { name?, industry?, logoUrl?, watchlist? } -> edit (logoUrl: null removes the logo;
//                                                                    watchlist: null clears it, see _lib/watchlist.js)
// DELETE /api/clients?id=...                                    -> owner only
export async function onRequestGet({ env, data }) {
    const { results } = await env.DB.prepare('SELECT * FROM clients WHERE org_id = ? ORDER BY name COLLATE NOCASE LIMIT ?').bind(data.auth.org.id, MAX_CLIENTS).all();
    return json({ clients: results.map(row), canDelete: data.auth.role === 'owner', max: MAX_CLIENTS }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const now = Math.floor(Date.now() / 1000);

    const existing = await env.DB.prepare('SELECT name FROM clients WHERE org_id = ?').bind(orgId).all();
    const names = new Set(existing.results.map((r) => r.name.toLowerCase()));

    const insert = async (item) => {
        const name = clip(item && item.name, 120), industry = clip(item && item.industry, 80);
        if (!name) return { error: 'Enter the client name.' };
        if (names.has(name.toLowerCase())) return { error: 'You already have a client with that name.', duplicate: true };
        if (names.size >= MAX_CLIENTS) return { error: `Limit of ${MAX_CLIENTS} clients reached.` };
        const logo = cleanLogo(item && item.logoUrl);
        if (logo.error) return { error: logo.error };
        const id = crypto.randomUUID();
        await env.DB.prepare('INSERT INTO clients (id, org_id, name, industry, logo_data_url, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)')
            .bind(id, orgId, name, industry || null, logo.value, data.auth.user.id, now, now).run();
        names.add(name.toLowerCase());
        return { id, name };
    };

    if (Array.isArray(b.import)) {
        if (b.import.length > MAX_CLIENTS) return json({ error: `Import at most ${MAX_CLIENTS} clients at once.` }, 400);
        const added = [];
        let skipped = 0;
        for (const item of b.import) {
            const r = await insert(item);
            if (r.id) added.push({ id: r.id, name: r.name }); else skipped++;
        }
        return json({ ok: true, added: added.length, skipped });
    }

    const r = await insert(b);
    if (r.error) return json({ error: r.error }, r.duplicate ? 409 : 400);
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

    const name = b.name !== undefined ? clip(b.name, 120) : cur.name;
    const industry = b.industry !== undefined ? clip(b.industry, 80) : cur.industry;
    if (!name) return json({ error: 'Enter the client name.' }, 400);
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
    await env.DB.prepare('UPDATE clients SET name = ?, industry = ?, logo_data_url = ?, watchlist = ?, updated_at = ? WHERE id = ? AND org_id = ?')
        .bind(name, industry || null, logo, watchlist, Math.floor(Date.now() / 1000), id, orgId).run();
    return json({ ok: true });
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    const res = await env.DB.prepare('DELETE FROM clients WHERE id = ? AND org_id = ?').bind(id, data.auth.org.id).run();
    if (!res.meta || !res.meta.changes) return json({ error: 'Not found.' }, 404);
    return json({ ok: true });
}
