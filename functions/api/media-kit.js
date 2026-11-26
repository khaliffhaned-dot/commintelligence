import { json } from '../_lib/intel.js';
import { auditAs } from '../_lib/audit.js';
import { getTenantId } from '../_lib/tenant.js';
import { MEDIA_LIMITS, MEDIA_TYPES, cleanCaption, cleanFileName, mediaHeaders, mediaKey, sha256Hex, sniffMediaType } from '../_lib/mediakit.js';

// The newsroom media kit: press photos, logos and fact sheets journalists can download from the organisation's public newsroom.
// GET    /api/media-kit                    -> { files, usage, limits, newsroomSlug, canDelete }
// GET    /api/media-kit?file=<id>          -> the file itself (for thumbnails in the app; signed in, own organisation only)
// POST   /api/media-kit                    multipart: file, caption?, postId?        members: upload (JPEG, PNG, WebP, SVG or PDF; 8 MB each)
// PATCH  /api/media-kit?id=<id>            { name?, caption?, postId? }               members: rename, caption, attach to a release (postId null detaches)
// DELETE /api/media-kit?id=<id>                                                       owners only
// Viewers read only (the API middleware refuses their writes). The type is read from the file's bytes; the browser's claim is ignored.
// Bytes live in R2 under "<orgId>/media/<id>", so deleting the organisation removes them with everything else (deleteOrgFiles).
const now = () => Math.floor(Date.now() / 1000);

const shape = (f) => ({
    id: f.id, name: f.file_name, caption: f.caption || '', contentType: f.content_type, size: f.size, sha256: f.sha256,
    postId: f.post_id || null, postTitle: f.post_title || null, postStatus: f.post_status || null,
    image: !!(MEDIA_TYPES[f.content_type] && MEDIA_TYPES[f.content_type].inline),
    createdBy: f.author_name || null, createdAt: f.created_at, updatedAt: f.updated_at,
});

async function usage(env, orgId) {
    const u = await env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM media_files WHERE org_id = ?').bind(orgId).first();
    return { files: u.n, bytes: u.bytes };
}

async function releaseOf(env, orgId, postId) {
    return env.DB.prepare('SELECT id, title, status FROM newsroom_posts WHERE id = ? AND org_id = ?').bind(String(postId), orgId).first();
}

export async function onRequestGet({ request, env, data }) {
    const orgId = getTenantId(data);
    const fileId = new URL(request.url).searchParams.get('file');
    if (fileId) {
        const f = await env.DB.prepare('SELECT * FROM media_files WHERE id = ? AND org_id = ?').bind(fileId, orgId).first();
        const obj = f && env.REPORTS ? await env.REPORTS.get(mediaKey(orgId, f.id)) : null;
        if (!obj) return json({ error: 'File not found.' }, 404);
        return new Response(obj.body, { headers: mediaHeaders(f, { isPublic: false }) });
    }
    const { results } = await env.DB.prepare(
        `SELECT f.*, p.title AS post_title, p.status AS post_status, u.name AS author_name FROM media_files f
         LEFT JOIN newsroom_posts p ON p.id = f.post_id AND p.org_id = f.org_id LEFT JOIN users u ON u.id = f.created_by
         WHERE f.org_id = ? ORDER BY f.created_at DESC LIMIT ?`,
    ).bind(orgId, MEDIA_LIMITS.files).all();
    const room = await env.DB.prepare('SELECT slug FROM newsrooms WHERE org_id = ?').bind(orgId).first();
    return json({ files: results.map(shape), usage: await usage(env, orgId), limits: MEDIA_LIMITS, newsroomSlug: room ? room.slug : null, canDelete: data.auth.role === 'owner' }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    const orgId = getTenantId(data);
    if (!env.REPORTS) return json({ error: 'File storage is not available right now.' }, 503);
    let form;
    try { form = await request.formData(); } catch { return json({ error: 'Send the file as a form upload (multipart/form-data).' }, 400); }
    const file = form.get('file');
    if (!file || typeof file === 'string') return json({ error: 'Choose a file to upload.' }, 400);
    if (!file.size) return json({ error: 'That file is empty.' }, 400);
    if (file.size > MEDIA_LIMITS.fileBytes) return json({ error: `That file is too large. Each file can be up to ${MEDIA_LIMITS.fileBytes / 1_000_000} MB.` }, 413);

    const used = await usage(env, orgId);
    if (used.files >= MEDIA_LIMITS.files) return json({ error: `The media kit holds up to ${MEDIA_LIMITS.files} files. Delete some first.` }, 409);
    if (used.bytes + file.size > MEDIA_LIMITS.orgBytes) return json({ error: `The media kit holds up to ${MEDIA_LIMITS.orgBytes / 1_000_000} MB in all. Delete some files first.` }, 409);

    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniffMediaType(bytes);
    if (!type) return json({ error: 'That is not a JPEG, PNG, WebP or SVG image, or a PDF. The type is checked from the file itself, not its name.' }, 415);
    const named = cleanFileName(file.name, type);
    if (named.error) return json({ error: named.error }, 415);

    const postId = String(form.get('postId') || '').trim() || null;
    if (postId && !(await releaseOf(env, orgId, postId))) return json({ error: 'Release not found.' }, 404);

    const id = crypto.randomUUID(), t = now(), sha256 = await sha256Hex(bytes);
    const caption = cleanCaption(form.get('caption'));
    await env.REPORTS.put(mediaKey(orgId, id), bytes, { httpMetadata: { contentType: type }, customMetadata: { sha256 } });
    try {
        await env.DB.prepare('INSERT INTO media_files (id, org_id, file_name, caption, content_type, size, sha256, post_id, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
            .bind(id, orgId, named.name, caption || null, type, bytes.length, sha256, postId, data.auth.user.id, t, t).run();
    } catch (e) {
        await env.REPORTS.delete(mediaKey(orgId, id)).catch(() => {}); // no stored file without its record
        throw e;
    }
    await auditAs(env, data, request, 'media.upload', named.name, `${type}, ${bytes.length} bytes`);
    return json({ ok: true, file: shape({ id, file_name: named.name, caption, content_type: type, size: bytes.length, sha256, post_id: postId, created_at: t, updated_at: t }) });
}

export async function onRequestPatch({ request, env, data }) {
    const orgId = getTenantId(data);
    const id = new URL(request.url).searchParams.get('id') || '';
    let b; try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const f = await env.DB.prepare('SELECT * FROM media_files WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!f) return json({ error: 'File not found.' }, 404);
    let name = f.file_name, caption = f.caption, postId = f.post_id;
    if (b.name !== undefined) {
        const named = cleanFileName(b.name, f.content_type);
        if (named.error) return json({ error: named.error }, 400);
        name = named.name;
    }
    if (b.caption !== undefined) caption = cleanCaption(b.caption) || null;
    if (b.postId !== undefined) {
        if (b.postId && !(await releaseOf(env, orgId, b.postId))) return json({ error: 'Release not found.' }, 404);
        postId = b.postId ? String(b.postId) : null;
    }
    await env.DB.prepare('UPDATE media_files SET file_name = ?, caption = ?, post_id = ?, updated_at = ? WHERE id = ? AND org_id = ?')
        .bind(name, caption, postId, now(), f.id, orgId).run();
    return json({ ok: true, name, caption: caption || '', postId });
}

export async function onRequestDelete({ request, env, data }) {
    const orgId = getTenantId(data);
    if (data.auth.role !== 'owner') return json({ error: 'Only an organisation owner can delete media kit files.' }, 403);
    const id = new URL(request.url).searchParams.get('id') || '';
    const f = await env.DB.prepare('SELECT id, file_name FROM media_files WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!f) return json({ error: 'File not found.' }, 404);
    if (env.REPORTS) await env.REPORTS.delete(mediaKey(orgId, f.id));
    await env.DB.prepare('DELETE FROM media_files WHERE id = ? AND org_id = ?').bind(f.id, orgId).run();
    await auditAs(env, data, request, 'media.delete', f.file_name, null);
    return json({ ok: true });
}
