import { json, sha256 } from '../_lib/intel.js';
import { requireOwner } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';

// Owner-only management of news sources for the communications intelligence pipeline.
// GET  /api/feeds          — list all feeds with health
// POST /api/feeds          — add { name, url, lang? }
// PATCH /api/feeds?id=<id>  — toggle active (body { active: 0|1 }, or omit to flip)
// DELETE /api/feeds?id=<id> — remove
// (ids are passed as a query param, like every other endpoint; Pages file routing does not match /api/feeds/<id>.)

export async function onRequestGet({ env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    if (!env.DB) return json({ error: 'Missing D1' }, 500);

    const { results } = await env.DB.prepare(
        `SELECT id, name, url, lang, active, created_at, last_ts, last_ok, last_items, last_error
         FROM feeds ORDER BY active DESC, name`
    ).all();
    return json({ feeds: results });
}

export async function onRequestPost({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    if (!env.DB) return json({ error: 'Missing D1' }, 500);

    const body = await request.json().catch(() => ({}));
    const name = String(body.name || '').trim();
    const url = String(body.url || '').trim();
    const lang = String(body.lang || '').trim().slice(0, 8) || null;

    if (!name || !url || !/^https?:\/\//i.test(url)) {
        return json({ error: 'name and a valid http(s) url are required' }, 400);
    }

    const id = (await sha256(url)).slice(0, 16);
    const now = Math.floor(Date.now() / 1000);
    try {
        await env.DB.prepare(
            'INSERT INTO feeds (id, name, url, lang, active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
        ).bind(id, name, url, lang, now).run();
        await auditAs(env, data, request, 'feeds.add', id, name);
        return json({ ok: true, id, name, url });
    } catch (e) {
        if (String(e.message || e).includes('UNIQUE')) return json({ error: 'URL already exists' }, 409);
        throw e;
    }
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    if (!env.DB) return json({ error: 'Missing D1' }, 500);
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'id required' }, 400);
    const res = await env.DB.prepare('DELETE FROM feeds WHERE id = ?').bind(id).run();
    if (res.meta.changes) await auditAs(env, data, request, 'feeds.delete', id, null);
    return json({ ok: true, deleted: res.meta.changes || 0 });
}

// Toggle: PATCH /api/feeds?id=<id> with { active: 0|1 } or an empty body to flip.
export async function onRequestPatch({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    if (!env.DB) return json({ error: 'Missing D1' }, 500);
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'id required' }, 400);

    const body = await request.json().catch(() => ({}));
    let active = body.active;
    if (active === undefined) {
        const cur = await env.DB.prepare('SELECT active FROM feeds WHERE id = ?').bind(id).first();
        if (!cur) return json({ error: 'not found' }, 404);
        active = cur.active ? 0 : 1;
    }
    active = active ? 1 : 0;
    await env.DB.prepare('UPDATE feeds SET active = ? WHERE id = ?').bind(active, id).run();
    await auditAs(env, data, request, 'feeds.toggle', id, String(active));
    return json({ ok: true, id, active });
}
