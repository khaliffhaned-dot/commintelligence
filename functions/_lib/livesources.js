// Live sources: social posts that reach the app the moment they are written, instead of when someone pulls. Telegram (webhook and public channel pages),
// Threads (official keyword search) and Bluesky (the public live stream). Everything here is pure or takes `env`, so it runs in the Pages app,
// the cron Worker and the tests alike. Posts land in the same social_posts table YouTube and Reddit use, and are tagged by the same classifier.
//
// Only official or public routes are used. LinkedIn and Facebook have no public search, so nothing here reads them.
import { classify } from './classify.js';
import { parseStored } from './watchlist.js';

export const RETENTION_DAYS = 14;
const clean = (s, n = 400) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const CHANNELS = new Set(['telegram', 'threads', 'bluesky', 'instagram']);

/** What to look for: each active client's name and watchlist terms, lowercased, at most 40. */
export async function watchTerms(env) {
    try {
        const { results } = await env.DB.prepare('SELECT name, watchlist FROM clients').all();
        const out = new Set();
        for (const c of results || []) {
            if (c.name && String(c.name).length >= 3) out.add(String(c.name).toLowerCase());
            const wl = parseStored(c.watchlist);
            for (const t of (wl && wl.include) || []) if (String(t).length >= 3) out.add(String(t).toLowerCase());
        }
        return [...out].slice(0, 40);
    } catch { return []; }
}

/** True when the text mentions any watched term. With no terms at all, nothing matches (so nothing is stored by accident). */
export const matches = (text, terms) => { const t = String(text || '').toLowerCase(); return terms.some((w) => t.includes(w)); };

const post = (p) => (CHANNELS.has(p.channel) && p.id && clean(p.text, 10) ? { id: String(p.id).slice(0, 200), channel: p.channel, text: clean(p.text), url: /^https?:\/\//i.test(p.url || '') ? p.url : '', label: clean(p.label, 80), publishedAt: Number(p.publishedAt) || Math.floor(Date.now() / 1000), score: Number(p.score) || 0 } : null);

/** A Telegram bot update (a channel post or a group message the bot can see) as a post. */
export function parseTelegramUpdate(u) {
    const m = u && (u.channel_post || u.message || u.edited_channel_post);
    if (!m || !m.chat) return [];
    const text = m.text || m.caption;
    if (!text) return [];
    const handle = m.chat.username;
    const p = post({ id: `tg:${m.chat.id}:${m.message_id}`, channel: 'telegram', text, url: handle ? `https://t.me/${handle}/${m.message_id}` : '', label: m.chat.title || handle || 'Telegram', publishedAt: m.date });
    return p ? [p] : [];
}

/** The public preview page of a Telegram channel (https://t.me/s/<handle>): its latest posts. It is the channel's own public page. */
export function parseTelegramPublic(html, handle) {
    const out = [];
    const blocks = String(html || '').split('tgme_widget_message_wrap').slice(1);
    for (const b of blocks) {
        const id = (b.match(/data-post="([^"]+)"/) || [])[1];
        const text = (b.match(/tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/) || [])[1];
        const when = (b.match(/<time[^>]*datetime="([^"]+)"/) || [])[1];
        if (!id || !text) continue;
        const p = post({ id: `tg:${id}`, channel: 'telegram', text, url: `https://t.me/${id}`, label: handle, publishedAt: when ? Math.floor(new Date(when).getTime() / 1000) : 0 });
        if (p) out.push(p);
    }
    return out;
}

/** The Threads keyword search response as posts. */
export function parseThreads(body) {
    return ((body && body.data) || []).map((t) => post({ id: `th:${t.id}`, channel: 'threads', text: t.text, url: t.permalink, label: t.username ? '@' + t.username : 'Threads', publishedAt: t.timestamp ? Math.floor(new Date(t.timestamp).getTime() / 1000) : 0, score: t.like_count })).filter(Boolean);
}

/** One Bluesky Jetstream event as a post, or null when it is not a new post. */
export function parseJetstream(ev) {
    const c = ev && ev.kind === 'commit' && ev.commit;
    if (!c || c.operation !== 'create' || c.collection !== 'app.bsky.feed.post' || !c.record || !c.record.text) return null;
    return post({ id: `bs:${ev.did}/${c.rkey}`, channel: 'bluesky', text: c.record.text, url: `https://bsky.app/profile/${ev.did}/post/${c.rkey}`, label: 'Bluesky', publishedAt: Math.floor((ev.time_us || Date.now() * 1000) / 1e6) });
}

/** Stores posts (a post already stored is left alone). Returns how many were new. */
export async function storeSocial(env, posts, now = Math.floor(Date.now() / 1000)) {
    const fresh = (posts || []).filter(Boolean);
    if (!fresh.length) return 0;
    const stmt = env.DB.prepare('INSERT OR IGNORE INTO social_posts (id, channel, text, url, label, published_at, fetched_at, score, classified) VALUES (?,?,?,?,?,?,?,?,0)');
    let added = 0;
    for (let i = 0; i < fresh.length; i += 50) {
        const res = await env.DB.batch(fresh.slice(i, i + 50).map((p) => stmt.bind(p.id, p.channel, p.text, p.url, p.label, p.publishedAt, now, p.score)));
        added += res.reduce((n, r) => n + (r.meta && r.meta.changes ? r.meta.changes : 0), 0);
    }
    return added;
}

/** Tags the newest untagged social posts with the classifier the news uses. Returns how many were tagged. */
/** Tags untagged social posts in small batches. Called on webhook ingest and by the queue. */
export async function tagSocial(env, limit = 24) {
    if (!env.AI) return 0;
    const { results } = await env.DB.prepare('SELECT id, text FROM social_posts WHERE classified = 0 ORDER BY published_at DESC LIMIT ?').bind(limit).all();
    const update = env.DB.prepare('UPDATE social_posts SET sector = ?, sentiment = ?, audience = ?, risk = ?, risk_conf = ?, classified = 1 WHERE id = ?');
    let tagged = 0;
    for (let i = 0; i < results.length; i += 12) {
        const batch = results.slice(i, i + 12);
        try {
            const tags = await classify(env, batch, 'social media comments and posts');
            await env.DB.batch(batch.map((it, j) => update.bind(tags[j].sector, tags[j].sentiment, tags[j].audience, tags[j].risk, tags[j].riskConf, it.id)));
            tagged += batch.length;
        } catch (e) { console.error('social tagging failed', e && e.message); }
    }
    return tagged;
}

export const threadsConfigured = (env) => !!env.THREADS_ACCESS_TOKEN;
export const telegramChannels = (env) => String(env.TELEGRAM_PUBLIC_CHANNELS || '').split(',').map((s) => s.trim().replace(/^@/, '')).filter((s) => /^[A-Za-z0-9_]{4,32}$/.test(s)).slice(0, 20);

/** Threads: the newest posts mentioning one term (official keyword search; needs the app's threads_keyword_search permission). */
export async function fetchThreads(env, term, fetchFn = fetch) {
    const u = new URL('https://graph.threads.net/keyword_search');
    u.searchParams.set('q', term); u.searchParams.set('search_type', 'RECENT'); u.searchParams.set('fields', 'id,text,permalink,username,timestamp,like_count'); u.searchParams.set('access_token', env.THREADS_ACCESS_TOKEN);
    const res = await fetchFn(u);
    if (!res.ok) throw new Error('Threads answered HTTP ' + res.status);
    return parseThreads(await res.json());
}

/** A Telegram public channel's latest posts. */
export async function fetchTelegramPublic(handle, fetchFn = fetch) {
    const res = await fetchFn(`https://t.me/s/${encodeURIComponent(handle)}`, { headers: { 'User-Agent': 'PRVAiL/1.0 (+https://prvail.my)' } });
    if (!res.ok) throw new Error('Telegram answered HTTP ' + res.status);
    return parseTelegramPublic(await res.text(), handle);
}

// ---- Instagram: the official hashtag search (needs an Instagram business account and an app approved for public content access) ----
export const instagramConfigured = (env) => !!(env.IG_USER_ID && env.IG_ACCESS_TOKEN);

/** A watched term as an Instagram hashtag: letters and digits only ("Bank Negara" becomes "banknegara"). Null when too short or not Latin. */
export const hashtagOf = (term) => { const t = String(term || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, ''); return t.length >= 3 && t.length <= 40 ? t : null; };

/** Instagram recent media for one hashtag as posts. Only posts whose caption names the term are kept, because a hashtag also catches unrelated posts. */
export function parseInstagram(body, term) {
    const t = String(term || '').toLowerCase();
    return ((body && body.data) || []).filter((m) => m && m.caption && (!t || String(m.caption).toLowerCase().includes(t))).map((m) => post({ id: 'ig:' + m.id, channel: 'instagram', text: m.caption, url: m.permalink, label: 'Instagram', publishedAt: m.timestamp ? Math.floor(new Date(m.timestamp).getTime() / 1000) : 0, score: m.like_count })).filter(Boolean);
}

/** The newest public Instagram posts under the hashtag for one watched term. Instagram allows 30 different hashtags per 7 days, so the hashtag's id is remembered. */
export async function fetchInstagram(env, term, fetchFn = fetch) {
    const tag = hashtagOf(term);
    if (!tag) return [];
    const base = 'https://graph.facebook.com/v21.0/';
    const get = async (path, params) => { const u = new URL(base + path); for (const [k, v] of Object.entries({ ...params, access_token: env.IG_ACCESS_TOKEN })) u.searchParams.set(k, v); const r = await fetchFn(u); if (!r.ok) throw new Error('Instagram answered HTTP ' + r.status); return r.json(); };
    const key = 'ig:tag:' + tag;
    let id = env.CACHE ? await env.CACHE.get(key).catch(() => null) : null;
    if (!id) {
        const s = await get('ig_hashtag_search', { user_id: env.IG_USER_ID, q: tag });
        id = s && s.data && s.data[0] && s.data[0].id;
        if (!id) return [];
        if (env.CACHE) await env.CACHE.put(key, String(id), { expirationTtl: 7 * 86400 }).catch(() => {});
    }
    return parseInstagram(await get(id + '/recent_media', { user_id: env.IG_USER_ID, fields: 'id,caption,permalink,timestamp,like_count' }), term);
}
