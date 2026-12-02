import { json } from '../../_lib/intel.js';
import { sharedCache } from '../../_lib/cache.js';

// GET /api/public/ticker
//
// The headlines for the landing page's news strip. No session: the landing page is public. It returns only what a news site publishes about
// itself and nothing about any customer: a headline, the outlet's name, the link to the original and the time it was published. It reads
// the shared news table (the same stored articles every organisation sees), never anything an organisation owns, and the answer is the
// same for everyone, so it is cached for five minutes and a visitor cannot make it do more work than one query per five minutes.
//
// It carries sector news only: an article the platform tagged with a sector (finance, energy, telecom, policy and so on). General news
// tagged "Other" (crime, accidents, weather) is left out, because this strip sits above a business product's headline.
//
// "Real" is a rule, not a hope: every item is a stored article with a real link, the newest first, from the last 24 hours. Nothing is
// invented, padded or sampled; if there is nothing recent the list is empty and the page hides the strip rather than show filler.

const WINDOW_SECONDS = 24 * 3600;
const MAX_ITEMS = 20;
const PER_OUTLET = 3; // so one busy outlet cannot be the whole strip
const TTL = 300;

/** A web address, or null: the strip links only to http(s) pages. */
const httpUrl = (u) => { try { const x = new URL(String(u)); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; } };

/** The newest stored articles, at most PER_OUTLET from each outlet, MAX_ITEMS in all, newest first. */
export function pickTicker(rows) {
    const seen = new Map();
    const out = [];
    for (const r of rows) {
        const url = httpUrl(r.url), title = String(r.title || '').replace(/\s+/g, ' ').trim(), source = String(r.source || '').trim();
        if (!url || !title || !source) continue;
        if ((seen.get(source) || 0) >= PER_OUTLET) continue;
        seen.set(source, (seen.get(source) || 0) + 1);
        out.push({ title: title.slice(0, 220), source: source.slice(0, 80), url, publishedAt: Number(r.published_at) });
        if (out.length >= MAX_ITEMS) break;
    }
    return out;
}

export async function onRequestGet({ env }) {
    const now = Math.floor(Date.now() / 1000);
    const items = await sharedCache(env, 'public-ticker', async () => {
        const rows = await env.DB.prepare("SELECT title, url, source, published_at FROM items WHERE published_at >= ?1 AND published_at <= ?2 AND sector IS NOT NULL AND sector <> 'Other' ORDER BY published_at DESC LIMIT 120")
            .bind(now - WINDOW_SECONDS, now + 300).all().then((r) => r.results || []);
        return pickTicker(rows);
    }, TTL);
    return json({ items, generatedAt: now }, 200, { 'Cache-Control': 'public, max-age=300, stale-while-revalidate=600' });
}
