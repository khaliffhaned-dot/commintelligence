// Global social buzz for a brand name, from LunarCrush's API. It covers X, TikTok, YouTube, Reddit and news worldwide, so a small local brand may show little or nothing.
// Configuration: LUNARCRUSH_API_KEY (a server secret: set it in the Cloudflare dashboard or with `wrangler pages secret put`, never in code or chat);
// optional LUNARCRUSH_API_BASE (default below). Every call costs one credit on the account, so results are cached and requests are limited by the route.
// The reply is read defensively (field names differ between plans and versions); anything missing comes back as null.
export const DEFAULT_BASE = 'https://lunarcrush.com/api4/public';
export const CACHE_SECONDS = 1800;

/** A topic in the form the service accepts: lower case, letters, digits, # $ _ and spaces, with spaces as dashes. Empty when nothing usable is left. */
export const topicSlug = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9#$_\s-]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

const NETWORKS = { tweet: 'X', x: 'X', twitter: 'X', 'youtube-video': 'YouTube', youtube: 'YouTube', 'tiktok-video': 'TikTok', tiktok: 'TikTok', 'reddit-post': 'Reddit', reddit: 'Reddit', 'instagram-post': 'Instagram', instagram: 'Instagram', news: 'News', 'news-article': 'News' };
/** "youtube-video" becomes "YouTube". Unknown names are shown as they came. */
export const networkLabel = (t) => NETWORKS[String(t || '').toLowerCase()] || String(t || '').slice(0, 30);

const num = (v) => { const n = Number(v); return v !== null && v !== undefined && v !== '' && Number.isFinite(n) ? n : null; };

/** The numbers worth showing from a topic reply: mentions, engagements, creators, a 0-100 sentiment, and a count per network. */
export function parseTopic(body) {
    const d = (body && (body.data || body)) || {};
    const mentions = num(d.num_posts ?? d.posts_active), interactions = num(d.interactions_24h ?? d.interactions), contributors = num(d.num_contributors ?? d.contributors_active);
    const counts = d.types_count && typeof d.types_count === 'object' ? d.types_count : null;
    const byNetwork = counts ? Object.entries(counts).map(([network, n]) => ({ network: networkLabel(network), n: num(n) })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, 6) : [];
    let sentiment = num(d.sentiment);
    if (sentiment === null && d.types_sentiment && counts) { // weight each network's score by how much it was posted
        let tot = 0, sum = 0;
        for (const [k, s] of Object.entries(d.types_sentiment)) { const w = num(counts[k]), v = num(s); if (w && v !== null) { tot += w; sum += w * v; } }
        sentiment = tot ? Math.round(sum / tot) : null;
    }
    const available = mentions !== null || interactions !== null || contributors !== null;
    return { available, mentions, interactions, contributors, sentiment: sentiment === null ? null : Math.max(0, Math.min(100, Math.round(sentiment))), byNetwork, title: d.title ? String(d.title).slice(0, 80) : null };
}

export class SocialError extends Error { constructor(message, status = 502) { super(message); this.name = 'SocialError'; this.status = status; } }
export const configured = (env) => !!(env && typeof env.LUNARCRUSH_API_KEY === 'string' && env.LUNARCRUSH_API_KEY.trim());

/** For an owner who has added the key and still sees "not set up": the setting names on this deployment that look like it (names only, never values). */
export function lookalikeSettings(env) {
    return Object.keys(env || {}).filter((k) => /lunar|crush/i.test(k)).slice(0, 5);
}

/** Fetches one topic. Returns the parsed numbers, or { available: false } when the service has nothing on it. Never includes the key or upstream error text. */
export async function fetchTopic(env, slug, fetchFn = fetch) {
    let res;
    try { res = await fetchFn(`${(env.LUNARCRUSH_API_BASE || DEFAULT_BASE).replace(/\/$/, '')}/topic/${encodeURIComponent(slug)}/v1`, { headers: { Authorization: `Bearer ${env.LUNARCRUSH_API_KEY}`, Accept: 'application/json' } }); }
    catch { throw new SocialError('The social data service could not be reached.'); }
    if (res.status === 404) return { available: false, mentions: null, interactions: null, contributors: null, sentiment: null, byNetwork: [], title: null };
    if (res.status === 401 || res.status === 403) throw new SocialError('The social data service is not set up correctly.', 503);
    if (res.status === 429) throw new SocialError('The social data service is busy or the account has run out of credits. Try again later.', 503);
    if (!res.ok) throw new SocialError('The social data service could not answer.');
    let body; try { body = await res.json(); } catch { throw new SocialError('The social data service sent an unreadable answer.'); }
    return parseTopic(body);
}

/** The posts behind the numbers: up to 8, each with its link (web addresses only), where it was posted, who posted it and its engagement. */
export function parsePosts(body) {
    const list = Array.isArray(body && body.data) ? body.data : Array.isArray(body) ? body : [];
    return list.map((p) => {
        const url = String(p.post_link ?? p.url ?? p.link ?? '');
        const title = String(p.post_title ?? p.post_text ?? p.text ?? p.title ?? '').replace(/\s+/g, ' ').trim();
        const at = num(p.post_created ?? p.created ?? p.time);
        return { title: title.slice(0, 220), url: /^https?:\/\//i.test(url) ? url.slice(0, 500) : null, network: networkLabel(p.post_type ?? p.network ?? p.type), creator: String(p.creator_display_name ?? p.creator_name ?? p.creator ?? '').slice(0, 60) || null, interactions: num(p.interactions_24h ?? p.interactions_total ?? p.interactions), at };
    }).filter((p) => p.title || p.url).slice(0, 8);
}

export async function fetchPosts(env, slug, fetchFn = fetch) {
    let res;
    try { res = await fetchFn(`${(env.LUNARCRUSH_API_BASE || DEFAULT_BASE).replace(/\/$/, '')}/topic/${encodeURIComponent(slug)}/posts/v1`, { headers: { Authorization: `Bearer ${env.LUNARCRUSH_API_KEY}`, Accept: 'application/json' } }); }
    catch { throw new SocialError('The social data service could not be reached.'); }
    if (res.status === 404) return [];
    if (res.status === 401 || res.status === 403) throw new SocialError('The social data service is not set up correctly.', 503);
    if (res.status === 429) throw new SocialError('The social data service is busy or the account has run out of credits. Try again later.', 503);
    if (!res.ok) throw new SocialError('The social data service could not answer.');
    let body; try { body = await res.json(); } catch { throw new SocialError('The social data service sent an unreadable answer.'); }
    return parsePosts(body);
}
