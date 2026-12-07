import { json } from '../_lib/intel.js';
import { auditAs } from '../_lib/audit.js';
import { canAccessClientId } from '../_lib/clientaccess.js';
import { LIMITS, NEWSROOM_SLUG, RESERVED_SLUGS, cleanText, slugify } from '../_lib/newsroom.js';

// The organisation's public newsroom (/n/<slug>) and its releases.
// GET    /api/newsroom                          -> { newsroom, posts, canPublish }
// PUT    /api/newsroom                          { slug, name, about?, contactEmail? }      owner only: set up or change the newsroom
// POST   /api/newsroom                          { title, body, summary?, clientId? }        a draft
// PATCH  /api/newsroom?id=...                   { title?, summary?, body?, clientId?, action? }
//        action: 'submit' (ask for approval), 'publish' (owner: approve and publish), 'unpublish' (owner), 'reject' (owner: back to draft)
// DELETE /api/newsroom?id=...                   owner, or the author of a draft
// Members write and submit; only an owner publishes, so nothing goes public without an approval step.
const now = () => Math.floor(Date.now() / 1000);
const isOwner = (data) => data.auth.role === 'owner';
const validEmail = (v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

const shape = (p) => ({
    id: p.id, slug: p.slug, title: p.title, summary: p.summary || '', body: p.body, status: p.status, clientId: p.client_id || null,
    clientName: p.client_name || null, createdBy: p.created_by || null, authorName: p.author_name || null, submittedAt: p.submitted_at || null, approvedBy: p.approver_name || null,
    publishedAt: p.published_at || null, createdAt: p.created_at, updatedAt: p.updated_at,
});

export async function onRequestGet({ env, data }) {
    const orgId = data.auth.org.id;
    const room = await env.DB.prepare('SELECT slug, name, about, contact_email AS contactEmail, updated_at AS updatedAt FROM newsrooms WHERE org_id = ?').bind(orgId).first();
    const { results } = await env.DB.prepare(
        `SELECT p.*, u.name AS author_name, a.name AS approver_name, cl.name AS client_name FROM newsroom_posts p
         LEFT JOIN users u ON u.id = p.created_by LEFT JOIN users a ON a.id = p.approved_by
         LEFT JOIN clients cl ON cl.id = p.client_id AND cl.org_id = p.org_id
         WHERE p.org_id = ? ORDER BY CASE p.status WHEN 'pending' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, COALESCE(p.published_at, p.updated_at) DESC LIMIT ?`,
    ).bind(orgId, LIMITS.posts).all();
    return json({ newsroom: room || null, posts: results.map(shape), canPublish: isOwner(data) }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPut({ request, env, data }) {
    if (!isOwner(data)) return json({ error: 'Only an organisation owner can set up the newsroom.' }, 403);
    let b; try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const slug = String(b.slug || '').trim().toLowerCase();
    const name = cleanText(b.name, LIMITS.name), about = cleanText(b.about, LIMITS.about), contactEmail = cleanText(b.contactEmail, 200).toLowerCase();
    if (!NEWSROOM_SLUG.test(slug) || RESERVED_SLUGS.has(slug)) return json({ error: 'Choose an address of 3 to 40 lower-case letters, digits or dashes (not starting or ending with a dash).' }, 400);
    if (!name) return json({ error: 'Give the newsroom a name.' }, 400);
    if (!validEmail(contactEmail)) return json({ error: 'Enter a valid press contact email, or leave it empty.' }, 400);
    const taken = await env.DB.prepare('SELECT org_id FROM newsrooms WHERE slug = ? AND org_id <> ?').bind(slug, orgId).first();
    if (taken) return json({ error: 'That address is taken. Try another.' }, 409);
    const t = now();
    await env.DB.prepare(`INSERT INTO newsrooms (org_id, slug, name, about, contact_email, created_at, updated_at) VALUES (?,?,?,?,?,?,?)
        ON CONFLICT(org_id) DO UPDATE SET slug = excluded.slug, name = excluded.name, about = excluded.about, contact_email = excluded.contact_email, updated_at = excluded.updated_at`)
        .bind(orgId, slug, name, about || null, contactEmail || null, t, t).run();
    await auditAs(env, data, request, 'newsroom.settings', slug, null);
    return json({ ok: true, slug });
}

async function uniqueSlug(env, orgId, title, exceptId = null) {
    const base = slugify(title);
    for (let i = 0; i < 50; i++) {
        const s = i ? `${base}-${i + 1}` : base;
        const hit = await env.DB.prepare('SELECT id FROM newsroom_posts WHERE org_id = ? AND slug = ?').bind(orgId, s).first();
        if (!hit || hit.id === exceptId) return s;
    }
    return `${base}-${crypto.randomUUID().slice(0, 6)}`;
}

export async function onRequestPost({ request, env, data }) {
    let b; try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const title = cleanText(b.title, LIMITS.title), body = cleanText(b.body, LIMITS.body), summary = cleanText(b.summary, LIMITS.summary);
    if (!title) return json({ error: 'Give the release a title.' }, 400);
    if (!body) return json({ error: 'Write the release text.' }, 400);
    if (b.clientId && !(await canAccessClientId(env, data.auth, b.clientId))) return json({ error: 'Client not found.' }, 404);
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM newsroom_posts WHERE org_id = ?').bind(orgId).first();
    if (count.n >= LIMITS.posts) return json({ error: `A newsroom holds up to ${LIMITS.posts} releases. Delete old drafts first.` }, 409);
    const id = crypto.randomUUID(), t = now(), slug = await uniqueSlug(env, orgId, title);
    await env.DB.prepare('INSERT INTO newsroom_posts (id, org_id, client_id, slug, title, summary, body, status, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, orgId, b.clientId || null, slug, title, summary || null, body, 'draft', data.auth.user.id, t, t).run();
    return json({ ok: true, id, slug });
}

export async function onRequestPatch({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id');
    let b; try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const post = await env.DB.prepare('SELECT * FROM newsroom_posts WHERE id = ? AND org_id = ?').bind(id || '', orgId).first();
    if (!post) return json({ error: 'Release not found.' }, 404);
    const owner = isOwner(data), t = now();
    const action = b.action || null;
    if (action && !['submit', 'publish', 'unpublish', 'reject'].includes(action)) return json({ error: 'Unknown action.' }, 400);
    if (['publish', 'unpublish', 'reject'].includes(action) && !owner) return json({ error: 'Only an organisation owner can approve or publish.' }, 403);
    if (post.status === 'published' && !owner && (b.title !== undefined || b.body !== undefined || b.summary !== undefined)) return json({ error: 'A published release can only be changed by an owner.' }, 403);

    const title = b.title !== undefined ? cleanText(b.title, LIMITS.title) : post.title;
    const body = b.body !== undefined ? cleanText(b.body, LIMITS.body) : post.body;
    const summary = b.summary !== undefined ? cleanText(b.summary, LIMITS.summary) : post.summary;
    if (!title || !body) return json({ error: 'A release needs a title and text.' }, 400);
    let clientId = post.client_id;
    if (b.clientId !== undefined) {
        if (b.clientId && !(await canAccessClientId(env, data.auth, b.clientId))) return json({ error: 'Client not found.' }, 404);
        clientId = b.clientId || null;
    }
    let status = post.status, submittedAt = post.submitted_at, approvedBy = post.approved_by, publishedAt = post.published_at;
    if (action === 'submit') { if (post.status === 'published') return json({ error: 'It is already published.' }, 409); status = 'pending'; submittedAt = t; }
    if (action === 'publish') {
        const room = await env.DB.prepare('SELECT slug FROM newsrooms WHERE org_id = ?').bind(orgId).first();
        if (!room) return json({ error: 'Set up the newsroom address first.' }, 409);
        status = 'published'; approvedBy = data.auth.user.id; publishedAt = post.published_at || t;
    }
    if (action === 'unpublish' || action === 'reject') { status = 'draft'; publishedAt = null; approvedBy = null; }
    const slug = title !== post.title && post.status !== 'published' ? await uniqueSlug(env, orgId, title, post.id) : post.slug; // a published address never changes
    await env.DB.prepare('UPDATE newsroom_posts SET title = ?, summary = ?, body = ?, client_id = ?, slug = ?, status = ?, submitted_at = ?, approved_by = ?, published_at = ?, updated_at = ? WHERE id = ? AND org_id = ?')
        .bind(title, summary || null, body, clientId, slug, status, submittedAt, approvedBy, publishedAt, t, post.id, orgId).run();
    if (action === 'publish' || action === 'unpublish') await auditAs(env, data, request, action === 'publish' ? 'newsroom.publish' : 'newsroom.unpublish', title.slice(0, 120), null);
    return json({ ok: true, status, slug });
}

export async function onRequestDelete({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id');
    const orgId = data.auth.org.id;
    const post = await env.DB.prepare('SELECT id, status, created_by, title FROM newsroom_posts WHERE id = ? AND org_id = ?').bind(id || '', orgId).first();
    if (!post) return json({ error: 'Release not found.' }, 404);
    const mine = post.created_by === data.auth.user.id && post.status !== 'published';
    if (!isOwner(data) && !mine) return json({ error: 'Only an owner, or the author of an unpublished draft, can delete it.' }, 403);
    await env.DB.prepare('DELETE FROM newsroom_posts WHERE id = ? AND org_id = ?').bind(post.id, orgId).run();
    await auditAs(env, data, request, 'newsroom.delete', String(post.title).slice(0, 120), null);
    return json({ ok: true });
}
