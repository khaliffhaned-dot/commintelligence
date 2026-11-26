// Newsroom helpers shared by the signed-in API (functions/api/newsroom.js) and the public pages (functions/n/[[path]].js).
import { MEDIA_TYPES, formatBytes } from './mediakit.js';

export const NEWSROOM_SLUG = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/; // 3 to 40 characters, letters, digits and dashes inside
export const RESERVED_SLUGS = new Set(['api', 'admin', 'app', 'www', 'prvail', 'peranti', 'login', 'signup', 'help', 'support', 'news', 'press']);
export const POST_STATUSES = ['draft', 'pending', 'published'];
export const LIMITS = { title: 160, summary: 400, body: 20000, about: 1200, name: 120, posts: 500 };

const clip = (v, n) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, n);
export const cleanText = clip;

/** A URL-safe slug from a title: lower case, dashes, at most 60 characters. */
export function slugify(title) {
    const s = String(title || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
    return s || 'release';
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** Plain text to safe HTML paragraphs: a blank line starts a new paragraph, a single line break stays a line break. */
export function paragraphs(text) {
    return String(text || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n');
}

const day = (ts) => new Date(ts * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' });

const page = (title, description, body, canonical) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}">${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ''}
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:type" content="website">
<style>
:root{color-scheme:light}body{margin:0;background:#f8fafc;color:#0f172a;font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:46rem;margin:0 auto;padding:2.5rem 1.25rem 4rem}header{border-bottom:1px solid #e2e8f0;padding-bottom:1.25rem;margin-bottom:1.75rem}
h1{font-size:1.9rem;line-height:1.2;margin:0 0 .4rem;letter-spacing:-.01em}h2{font-size:1.2rem;margin:0 0 .3rem}a{color:#b45309}
.about{color:#475569;margin:.3rem 0 0}.meta{color:#64748b;font-size:.85rem}.post{padding:1.1rem 0;border-bottom:1px solid #e2e8f0}
.post p{margin:.3rem 0 0;color:#334155}article p{margin:0 0 1rem}.back{display:inline-block;margin-bottom:1.2rem;font-size:.9rem}
footer{margin-top:3rem;color:#94a3b8;font-size:.8rem}
.media{margin-top:2.25rem}.media ul{list-style:none;padding:0;margin:.6rem 0 0}.media li{padding:.55rem 0;border-bottom:1px solid #e2e8f0}
.media .cap{color:#334155;display:block}
</style></head><body><div class="wrap">${body}<footer>Published with PRVAIL.</footer></div></body></html>`;

/** A "Media kit" list: each file with its caption, kind and size, and a download link at <base>/media/<id>. Empty when there are none. */
export function renderMedia(files, base, heading = 'Media kit') {
    if (!files || !files.length) return '';
    const items = files.map((f) => {
        const kind = (MEDIA_TYPES[f.content_type] || {}).label || 'File';
        return `<li><a href="${esc(base)}/media/${esc(f.id)}" download="${esc(f.file_name)}">${esc(f.file_name)}</a>${f.caption ? `<span class="cap">${esc(f.caption)}</span>` : ''}<span class="meta">${esc(kind)}, ${esc(formatBytes(f.size))}</span></li>`;
    }).join('');
    return `<section class="media"><h2>${esc(heading)}</h2><ul>${items}</ul></section>`;
}

export function renderIndex(room, posts, base, media = []) {
    const list = posts.length ? posts.map((p) => `<div class="post"><h2><a href="${esc(base)}/${esc(p.slug)}">${esc(p.title)}</a></h2><div class="meta">${esc(day(p.published_at))}</div>${p.summary ? `<p>${esc(p.summary)}</p>` : ''}</div>`).join('\n') : '<p class="about">No releases yet.</p>';
    const contact = room.contact_email ? `<p class="meta">Press contact: <a href="mailto:${esc(room.contact_email)}">${esc(room.contact_email)}</a></p>` : '';
    return page(`${room.name} newsroom`, room.about || `News releases from ${room.name}.`, `<header><h1>${esc(room.name)} newsroom</h1>${room.about ? `<p class="about">${esc(room.about)}</p>` : ''}${contact}</header>${list}${renderMedia(media, base)}`, null);
}

export function renderPost(room, post, base, media = []) {
    const contact = room.contact_email ? `<p class="meta">Media enquiries: <a href="mailto:${esc(room.contact_email)}">${esc(room.contact_email)}</a></p>` : '';
    return page(`${post.title} | ${room.name}`, post.summary || post.title, `<a class="back" href="${esc(base)}">&larr; ${esc(room.name)} newsroom</a><article><h1>${esc(post.title)}</h1><div class="meta">${esc(day(post.published_at))}</div>${post.summary ? `<p class="about">${esc(post.summary)}</p>` : ''}<div style="margin-top:1.5rem">${paragraphs(post.body)}</div>${renderMedia(media, base, 'Photos and files')}${contact}</article>`, null);
}

export const notFound = () => new Response(page('Not found', 'This page does not exist.', '<h1>Not found</h1><p class="about">This newsroom or release does not exist, or it is not published.</p>', null), { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
