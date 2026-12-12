import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
import { pickTicker, onRequestGet } from '../functions/api/public/ticker.js';
import { onRequest as middleware } from '../functions/api/_middleware.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const T = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../news-ticker.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));

const NOW = 1_800_000_000;
const row = (n, source = 'NST', extra = {}) => ({ title: `Headline ${n}`, url: `https://${source.toLowerCase()}.example.my/a/${n}`, source, published_at: NOW - n * 60, ...extra });

// ---- the route ----
test('the ticker takes real stored articles only: a web link, a headline and an outlet, newest first, at most 3 per outlet and 20 in all', () => {
    const rows = [];
    for (let i = 0; i < 12; i++) rows.push(row(i, 'NST'));
    for (let i = 12; i < 40; i++) rows.push(row(i, `Outlet${i}`));
    const out = pickTicker(rows);
    assert.equal(out.length, 20);
    assert.equal(out.filter((x) => x.source === 'NST').length, 3, 'one busy outlet cannot be the whole strip');
    assert.ok(out.every((x, i) => i === 0 || x.publishedAt <= out[i - 1].publishedAt), 'newest first');
    assert.deepEqual(Object.keys(out[0]).sort(), ['publishedAt', 'source', 'title', 'url'], 'nothing else about an article leaves the server (no tag, no sector)');
});

test('anything that is not a real article is dropped, never repaired: a non-web link, a missing title or a missing outlet', () => {
    const out = pickTicker([
        row(1, 'A', { url: 'javascript:alert(1)' }), row(2, 'B', { url: 'not a url' }), row(3, 'C', { title: '   ' }),
        row(4, 'D', { source: '' }), row(5, 'E', { url: 'ftp://x.my/a' }), row(6, 'F'),
    ]);
    assert.deepEqual(out.map((x) => x.source), ['F']);
});

test('the answer is public and cached: the same for everyone, for five minutes', async () => {
    let asked = 0;
    const env = { DB: { prepare: (sql) => { asked++; assert.match(sql, /FROM items WHERE published_at >= \?1 AND published_at <= \?2 AND sector IS NOT NULL AND sector <> 'Other' ORDER BY published_at DESC LIMIT/); return { bind: (a, b) => { assert.ok(b - a >= 86400, 'a 24-hour window'); return { all: async () => ({ results: [row(1), row(2, 'Star')] }) }; } }; } } };
    const res = await onRequestGet({ env });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('Cache-Control'), /public, max-age=300/);
    const body = await res.json();
    assert.equal(body.items.length, 2);
    assert.ok(body.generatedAt > 0);
    assert.equal(asked, 1);
});

test('nothing recent means an empty list, not filler', async () => {
    const env = { DB: { prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }) }) }) } };
    assert.deepEqual((await (await onRequestGet({ env })).json()).items, []);
});

// ---- the gate ----
const through = async (method, path) => {
    let reachedRoute = false;
    const res = await middleware({ request: new Request('https://app.test' + path, { method, headers: method === 'GET' ? {} : { 'X-Requested-With': 'fetch' } }), env: { DB: {} }, data: {}, next: async () => { reachedRoute = true; return new Response('ok'); } });
    return { status: res.status, reachedRoute };
};

test('/api/public/* is open to a plain read without a session, and to nothing else', async () => {
    const read1 = await through('GET', '/api/public/ticker');
    assert.equal(read1.reachedRoute, true);
    assert.equal(read1.status, 200);
    const write = await through('POST', '/api/public/ticker');
    assert.equal(write.reachedRoute, false, 'a write never reaches a public route');
    assert.equal(write.status, 404);
    const other = await through('GET', '/api/overview');
    assert.equal(other.status, 401, 'every other route still needs a session');
    assert.equal(other.reachedRoute, false);
    assert.equal((await through('GET', '/api/v1/public/ticker')).reachedRoute, true, 'the versioned name is judged the same');
});

// ---- the client ----
test('times are short and honest', () => {
    assert.equal(T.agoText(NOW - 30, NOW), 'just now');
    assert.equal(T.agoText(NOW - 5 * 60, NOW), '5 min ago');
    assert.equal(T.agoText(NOW - 3 * 3600, NOW), '3 h ago');
    assert.equal(T.agoText(NOW - 30 * 3600, NOW), 'yesterday');
    assert.equal(T.agoText(NOW + 500, NOW), 'just now', 'a clock skewed into the future is not "in the future"');
});

test('"Live" is said only while the newest story is under 90 minutes old; after that it says "Latest"', () => {
    const items = (age) => [{ title: 't', source: 's', url: 'https://x.my/a', publishedAt: NOW - age }];
    assert.equal(T.strapLabel(items(10 * 60), NOW).word, 'Live');
    assert.equal(T.strapLabel(items(89 * 60), NOW).word, 'Live');
    assert.equal(T.strapLabel(items(4 * 3600), NOW).word, 'Latest');
    assert.match(T.strapLabel(items(10 * 60), NOW).detail, /newest 10 min ago/);
});

test('the client keeps only what is safe to show: a web link, a headline, an outlet and a real time', () => {
    const good = { title: ' A headline ', source: 'NST', url: 'https://nst.com.my/a', publishedAt: NOW };
    const out = T.cleanItems([good, { ...good, url: 'javascript:alert(1)' }, { ...good, title: '' }, { ...good, source: '' }, { ...good, publishedAt: 'x' }, { ...good, publishedAt: 0 }, null, 'text']);
    assert.equal(out.length, 1);
    assert.equal(out[0].title, 'A headline');
    assert.deepEqual(T.cleanItems('not a list'), []);
    assert.deepEqual(T.cleanItems(undefined), []);
});

test('the strip is built from text and real links, hidden when there is nothing, and honest about motion', () => {
    const src = read('../news-ticker.ts'), html = read('../index.html'), css = read('../index.css'), app = read('../index.tsx');
    assert.ok(!/innerHTML/.test(src), 'headlines are set as text, never as markup');
    assert.match(src, /a\.target = '_blank'; a\.rel = 'noopener noreferrer'/, 'each one links to the outlet\'s own article');
    assert.ok(src.includes("if (!items.length) { strap.hidden = true; strap.classList.add('is-empty'); return false; }"), 'no items, no strip: never filler');
    assert.match(src, /catch \{\s*return renderStrap\(root, \[\], now\(\)\)/, 'a failed request hides it too');
    assert.match(src, /'\/api\/public\/outlet-icon\?host='/, 'marks come from this site, not a favicon service');
    assert.ok(!/google\.com\/s2|favicons/.test(src));
    // above the hero, below the header, hidden until it has something
    assert.ok(html.indexOf('id="news-strap"') > html.indexOf('</header>') && html.indexOf('id="news-strap"') < html.indexOf('<main class="landing-hero lp-hero" id="landing-main" tabindex="-1">'), 'directly above the hero');
    assert.match(html, /<section class="news-strap" id="news-strap" aria-label="Latest Malaysian headlines" hidden>/);
    assert.ok(!/news-strap__pause/.test(html + css + src), 'no pause button: the strip runs without stopping');
    assert.match(app, /initNewsTicker\(document\.getElementById\('landing-page'\) \|\| document\)/);
    assert.match(css, /\.news-strap:hover \.news-strap__track[^{]*\{ animation-play-state: paused; \}/, 'pauses under the pointer');
    assert.match(css, /prefers-reduced-motion: reduce\) \{[^]*?\.news-strap__track \{ animation: none; \}/, 'does not move for anyone who asked for less motion');
    assert.match(css, /\.news-strap__item\.is-copy \{ display: none; \}/, 'and then shows one copy of the list, scrollable by hand');
});

test("the strip's text is white on its dark band even though the landing page colours its own links dark", () => {
    const css = read('../index.css');
    assert.match(css, /html\[data-theme\] #landing-page \.news-strap a,\s*html\[data-theme\] #landing-page \.news-strap \.news-strap__title \{ color: #ffffff; \}/);
    assert.match(css, /#landing-page \.news-strap \.news-strap__ago,[^{]*\{ color: #cbd5e1; \}/);
});

test('the strip carries sector news only, and moves at a reading pace', () => {
    const route = read('../functions/api/public/ticker.js');
    assert.match(route, /AND sector IS NOT NULL AND sector <> 'Other'/, 'general news tagged Other is left out');
    assert.equal(T.SECONDS_PER_ITEM, 14);
    assert.match(read('../news-ticker.ts'), /Math\.max\(70, items\.length \* SECONDS_PER_ITEM\)/);
});

test('the strip keeps its place while the headlines load, so the page below does not jump, and collapses only when the list is empty', async () => {
    const fs = await import('node:fs');
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8'), ts = fs.readFileSync(new URL('../news-ticker.ts', import.meta.url), 'utf8');
    assert.ok(css.includes('.news-strap[hidden]:not(.is-empty) > * { visibility: hidden; }'));
    assert.ok(css.includes('.news-strap.is-empty { display: none; }'));
    assert.ok(ts.includes("strap.classList.add('is-empty')") && ts.includes("strap.classList.remove('is-empty')"));
});

test('cleanItems turns entities in a headline and its source into characters, including double-encoded ones', () => {
    const [a, b] = T.cleanItems([
        { title: 'Court to hear Rosmah&#8217;s bid', source: 'Sarawak Tribune', url: 'https://example.my/a', publishedAt: 1700000000 },
        { title: 'Tom &amp;#38; Jerry &quot;live&quot;', source: 'A &amp; B', url: 'https://example.my/b', publishedAt: 1700000000 },
    ]);
    assert.equal(a.title, 'Court to hear Rosmah’s bid');
    assert.equal(b.title, 'Tom & Jerry "live"');
    assert.equal(b.source, 'A & B');
});
