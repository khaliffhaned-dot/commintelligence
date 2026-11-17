import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { KINDS, TAG_FIELDS, reviewSummary } from '../_lib/tags.js';

const PER_ORG_PER_DAY = 1000;

// GET    /api/tag-reviews                                  -> how often the AI's tags agree with this organisation's reviews
// POST   /api/tag-reviews { kind, itemId, field, value }   -> record a review: the AI was right (same value) or wrong (a different one)
// DELETE /api/tag-reviews?kind=&itemId=&field=             -> remove a review; the AI's tag applies again
export async function onRequestGet({ env, data }) {
    return json({ summary: await reviewSummary(env.DB, data.auth.org.id) }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const kind = KINDS[b.kind] ? b.kind : null, field = TAG_FIELDS[b.field] ? b.field : null;
    if (!kind) return json({ error: 'Kind must be news or social.' }, 400);
    if (!field) return json({ error: 'Field must be sentiment, sector or audience.' }, 400);
    if (!TAG_FIELDS[field].includes(b.value)) return json({ error: `Not a valid ${field}.` }, 400);
    const itemId = String(b.itemId || '');
    if (!itemId || itemId.length > 200) return json({ error: 'Missing item.' }, 400);
    if (!(await allowAttempt(env, `tagrev:${orgId}`, PER_ORG_PER_DAY, 86400))) return json({ error: 'Too many reviews today. Try again tomorrow.' }, 429);

    // The AI's tag is read from the stored item, never taken from the browser, so the accuracy figure cannot be manufactured.
    const item = await env.DB.prepare(`SELECT ${field} AS ai FROM ${KINDS[kind].table} WHERE id = ?`).bind(itemId).first();
    if (!item) return json({ error: 'That item was not found.' }, 404);

    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare(
        `INSERT INTO tag_reviews (id, org_id, item_kind, item_id, field, ai_value, reviewer_value, reviewer_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)
         ON CONFLICT(org_id, item_kind, item_id, field) DO UPDATE SET reviewer_value = excluded.reviewer_value, reviewer_id = excluded.reviewer_id, created_at = excluded.created_at`,
    ).bind(crypto.randomUUID(), orgId, kind, itemId, field, item.ai || null, b.value, data.auth.user.id, now).run();
    return json({ ok: true, agreed: (item.ai || '') === b.value, summary: await reviewSummary(env.DB, orgId) });
}

export async function onRequestDelete({ request, env, data }) {
    const u = new URL(request.url);
    const kind = u.searchParams.get('kind'), field = u.searchParams.get('field'), itemId = u.searchParams.get('itemId');
    if (!KINDS[kind] || !TAG_FIELDS[field] || !itemId) return json({ error: 'Missing or invalid kind, field or itemId.' }, 400);
    const res = await env.DB.prepare('DELETE FROM tag_reviews WHERE org_id = ? AND item_kind = ? AND item_id = ? AND field = ?').bind(data.auth.org.id, kind, itemId, field).run();
    if (!res.meta || !res.meta.changes) return json({ error: 'Not found.' }, 404);
    return json({ ok: true, summary: await reviewSummary(env.DB, data.auth.org.id) });
}
