import { notFound, renderIndex, renderPost } from '../_lib/newsroom.js';

// Public newsroom pages, no sign-in: /n/<newsroom>  and  /n/<newsroom>/<release>
// Only published releases are ever shown. Pages are cached briefly at the edge.
export async function onRequestGet({ request, env, params }) {
    const parts = (Array.isArray(params.path) ? params.path : [params.path]).filter(Boolean).map((p) => String(p).toLowerCase());
    if (!parts.length || parts.length > 2) return notFound();
    const room = await env.DB.prepare('SELECT org_id, slug, name, about, contact_email FROM newsrooms WHERE slug = ?').bind(parts[0]).first();
    if (!room) return notFound();
    const base = `/n/${room.slug}`;
    const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' };
    if (parts.length === 1) {
        const { results } = await env.DB.prepare("SELECT slug, title, summary, published_at FROM newsroom_posts WHERE org_id = ? AND status = 'published' ORDER BY published_at DESC LIMIT 100").bind(room.org_id).all();
        return new Response(renderIndex(room, results, base), { headers });
    }
    const post = await env.DB.prepare("SELECT slug, title, summary, body, published_at FROM newsroom_posts WHERE org_id = ? AND slug = ? AND status = 'published'").bind(room.org_id, parts[1]).first();
    if (!post) return notFound();
    return new Response(renderPost(room, post, base), { headers });
}
