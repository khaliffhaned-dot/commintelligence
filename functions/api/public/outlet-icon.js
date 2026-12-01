import { json } from '../../_lib/intel.js';
import { isPublicHost, fetchSite, extractLogoCandidates, fetchLogo } from '../../_lib/site.js';

// GET /api/outlet-icon?host=www.nst.com.my
//
// The outlet's own mark, for the briefing's ticker. The browser asks this app, never a favicon service, so nobody outside learns which
// outlets a customer is reading. Three things keep it from being a way to make this worker fetch anything:
//   1. it needs a session, like every /api route;
//   2. the host must be one that already published coverage we stored, so it is a Malaysian newsroom and not an address of someone's choosing;
//   3. isPublicHost blocks internal and numeric addresses, and only an image of a known type under 100 KB is returned.
// Found icons are kept in KV for a month and misses for a day, so a run of the ticker costs at most one fetch per outlet per month.

const HIT_TTL = 60 * 60 * 24 * 30;
const MISS_TTL = 60 * 60 * 24;

/** True when this host published at least one article we have stored. */
async function knownOutlet(env, host) {
    if (!env.DB) return false;
    const row = await env.DB.prepare('SELECT 1 AS ok FROM items WHERE url LIKE ?1 OR url LIKE ?2 LIMIT 1')
        .bind(`https://${host}/%`, `http://${host}/%`).first();
    return !!row;
}

/** The outlet's icon as a data URL: the marks its own home page names, best first. Null when none of them is a usable image.
 *  (Only PNG, JPEG, WebP and GIF: an .ico is skipped, which is why a plain /favicon.ico outlet shows its name instead.) */
async function findIcon(host) {
    const site = await fetchSite(`https://${host}`).catch(() => null);
    if (!site || !site.html) return null;
    return (await fetchLogo(extractLogoCandidates(site.html, `https://${host}`))) || null;
}

export async function onRequestGet({ request, env }) {
    const host = String(new URL(request.url).searchParams.get('host') || '').toLowerCase().trim();
    if (!isPublicHost(host)) return json({ error: 'Not an outlet address.' }, 400);

    const key = `outleticon:${host}`;
    let stored = env.CACHE ? await env.CACHE.get(key) : null;
    if (stored === 'none') return json({ error: 'No icon.' }, 404);

    if (!stored) {
        if (!(await knownOutlet(env, host))) return json({ error: 'Not an outlet we store coverage from.' }, 404);
        stored = await findIcon(host);
        if (env.CACHE) await env.CACHE.put(key, stored || 'none', { expirationTtl: stored ? HIT_TTL : MISS_TTL });
        if (!stored) return json({ error: 'No icon.' }, 404);
    }

    const m = /^data:([a-z/+-]+);base64,(.+)$/i.exec(stored);
    if (!m) return json({ error: 'No icon.' }, 404);
    const bin = atob(m[2]), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Response(bytes, {
        headers: {
            'Content-Type': m[1],
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'; sandbox",
            'Cache-Control': 'private, max-age=86400',
        },
    });
}
