import { notFound, renderIndex, renderPost } from '../_lib/newsroom.js';
import { mediaHeaders, mediaKey } from '../_lib/mediakit.js';

// Public newsroom pages, no sign-in: /n/<newsroom>  and  /n/<newsroom>/<release>  and media kit files at /n/<newsroom>/media/<id>
// Only published releases are ever shown. A media kit file is public when it belongs to an existing newsroom and is either in the general
// kit (no release) or attached to a release that is published. Pages are cached briefly at the edge.
const PUBLIC_FILE = `SELECT f.id, f.file_name, f.caption, f.content_type, f.size, f.sha256, f.created_at FROM media_files f
    LEFT JOIN newsroom_posts p ON p.id = f.post_id AND p.org_id = f.org_id
    WHERE f.org_id = ? AND (f.post_id IS NULL OR p.status = 'published')`;

export async function onRequestGet({ request, env, params }) {
    const parts = (Array.isArray(params.path) ? params.path : [params.path]).filter(Boolean).map((p) => String(p).toLowerCase());
    if (!parts.length || parts.length > 3 || (parts.length === 3 && parts[1] !== 'media')) return notFound();
    const room = await env.DB.prepare('SELECT org_id, slug, name, about, contact_email FROM newsrooms WHERE slug = ?').bind(parts[0]).first();
    if (!room) return notFound();
    const base = `/n/${room.slug}`;
    if (parts.length === 3) return serveFile(request, env, room, parts[2]);
    const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' };
    if (parts.length === 1) {
        const { results } = await env.DB.prepare("SELECT slug, title, summary, published_at FROM newsroom_posts WHERE org_id = ? AND status = 'published' ORDER BY published_at DESC LIMIT 100").bind(room.org_id).all();
        const media = (await env.DB.prepare(`${PUBLIC_FILE} AND f.post_id IS NULL ORDER BY f.created_at DESC LIMIT 100`).bind(room.org_id).all()).results;
        return new Response(renderIndex(room, results, base, media), { headers });
    }
    const post = await env.DB.prepare("SELECT id, slug, title, summary, body, published_at FROM newsroom_posts WHERE org_id = ? AND slug = ? AND status = 'published'").bind(room.org_id, parts[1]).first();
    if (!post) return notFound();
    const media = (await env.DB.prepare(`${PUBLIC_FILE} AND f.post_id = ? ORDER BY f.created_at LIMIT 100`).bind(room.org_id, post.id).all()).results;
    return new Response(renderPost(room, post, base, media), { headers });
}

async function serveFile(request, env, room, id) {
    if (!/^[0-9a-f-]{36}$/.test(id) || !env.REPORTS) return notFound();
    const file = await env.DB.prepare(`${PUBLIC_FILE} AND f.id = ?`).bind(room.org_id, id).first();
    if (!file) return notFound();
    const headers = mediaHeaders(file, { isPublic: true });
    if (request.headers.get('If-None-Match') === headers.ETag) return new Response(null, { status: 304, headers });
    const obj = await env.REPORTS.get(mediaKey(room.org_id, file.id));
    if (!obj) return notFound();
    return new Response(obj.body, { headers });
}
