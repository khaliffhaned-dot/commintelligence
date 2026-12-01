import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const read = (f) => fs.readFileSync(path.join(pub, f), 'utf8').replace(/\r\n/g, '\n');

/** Parses robots.txt into groups ({ agents, rules }) the way RFC 9309 describes: consecutive User-agent lines share the rules that follow. */
function parseRobots(text) {
    const groups = [], sitemaps = [];
    let cur = null, lastWasAgent = false;
    for (const raw of text.split('\n')) {
        const line = raw.replace(/#.*$/, '').trim();
        if (!line) continue;
        const m = /^([A-Za-z-]+):\s*(.*)$/.exec(line);
        assert.ok(m, 'not a directive: ' + line);
        const key = m[1].toLowerCase(), value = m[2];
        if (key === 'sitemap') { sitemaps.push(value); continue; }
        if (key === 'user-agent') {
            if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
            cur.agents.push(value); lastWasAgent = true; continue;
        }
        assert.ok(['allow', 'disallow', 'crawl-delay', 'content-signal'].includes(key), 'unknown directive: ' + key);
        assert.ok(cur, 'a rule before any User-agent: ' + line);
        cur.rules.push([key, value]); lastWasAgent = false;
    }
    return { groups, sitemaps };
}
const groupFor = (robots, agent) => robots.groups.find((g) => g.agents.some((a) => a.toLowerCase() === agent.toLowerCase()));
const has = (g, kind, value) => g.rules.some(([k, v]) => k === kind && v === value);
/** The group's Content-Signal as { 'ai-train': 'no', ... }. Each signal is yes or no, written once. */
function signals(g) {
    const lines = g.rules.filter(([k]) => k === 'content-signal');
    assert.equal(lines.length, 1, 'one Content-Signal line per group');
    const out = {};
    for (const part of lines[0][1].split(',')) {
        const m = /^\s*(ai-train|search|ai-input)=(yes|no)\s*$/.exec(part);
        assert.ok(m, 'bad signal: ' + part);
        assert.ok(!(m[1] in out), 'signal repeated: ' + m[1]);
        out[m[1]] = m[2];
    }
    assert.deepEqual(Object.keys(out).sort(), ['ai-input', 'ai-train', 'search'], 'all three signals are declared');
    return out;
}

test('robots.txt: valid per RFC 9309, with explicit AI-crawler rules, the API always off limits, and a real sitemap', () => {
    const robots = parseRobots(read('robots.txt'));

    // everyone else: open, but not the API
    const any = groupFor(robots, '*');
    assert.ok(any && has(any, 'allow', '/') && has(any, 'disallow', '/api/'));

    // AI search / answer crawlers: allowed, so the product can appear in AI answers (never the API)
    for (const bot of ['OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot']) {
        const g = groupFor(robots, bot);
        assert.ok(g, bot + ' has an explicit group');
        assert.ok(has(g, 'allow', '/') && has(g, 'disallow', '/api/') && !has(g, 'disallow', '/'), bot + ' is allowed but kept off /api/');
    }
    // AI training crawlers: not allowed at all
    for (const bot of ['GPTBot', 'ClaudeBot', 'Claude-Web', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'Bytespider', 'Amazonbot']) {
        const g = groupFor(robots, bot);
        assert.ok(g, bot + ' has an explicit group');
        assert.ok(has(g, 'disallow', '/') && !has(g, 'allow', '/'), bot + ' is blocked');
    }
    // a crawler that has its own group ignores the "*" group, so no group may leave the API open
    for (const g of robots.groups) assert.ok(has(g, 'disallow', '/') || has(g, 'disallow', '/api/'), 'group for ' + g.agents.join(', ') + ' blocks the API');
    // no bot appears in two groups (that would be ambiguous)
    const all = robots.groups.flatMap((g) => g.agents.map((a) => a.toLowerCase()));
    assert.equal(new Set(all).size, all.length, 'each user-agent is named once');

    // Content signals match the allow/disallow policy above
    assert.deepEqual(signals(any), { 'ai-train': 'no', search: 'yes', 'ai-input': 'yes' });
    assert.deepEqual(signals(groupFor(robots, 'OAI-SearchBot')), { 'ai-train': 'no', search: 'yes', 'ai-input': 'yes' });
    assert.deepEqual(signals(groupFor(robots, 'GPTBot')), { 'ai-train': 'no', search: 'no', 'ai-input': 'no' });
    for (const g of robots.groups) assert.equal(signals(g)['ai-train'], 'no', 'nobody may train on the content: ' + g.agents.join(', '));

    assert.deepEqual(robots.sitemaps, ['https://peranti.app/sitemap.xml'], 'an absolute URL on the official domain');
    assert.ok(fs.existsSync(path.join(pub, 'sitemap.xml')), 'the sitemap it names exists');
});

test('sitemap.xml: well formed, official domain only, and every page it lists exists', () => {
    const xml = read('sitemap.xml');
    assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
    assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    assert.ok(locs.length >= 3 && new Set(locs).size === locs.length, 'no duplicates');
    for (const loc of locs) {
        const u = new URL(loc);
        assert.equal(u.origin, 'https://peranti.app');
        if (u.pathname !== '/') assert.ok(fs.existsSync(path.join(pub, u.pathname.slice(1) + '.html')), loc + ' is a page in public/ (clean URL, no .html)');
    }
    assert.ok(!locs.some((l) => l.includes('/api/')), 'nothing from the API');
});

test('CSP allows exactly what the Content Credentials check needs, and nothing broader', () => {
    const headers = fs.readFileSync(path.join(pub, '_headers'), 'utf8');
    const csp = (headers.match(/Content-Security-Policy: (.*)/) || [])[1] || '';
    assert.match(csp, /script-src [^;]*'wasm-unsafe-eval'/, 'WebAssembly may compile');
    assert.ok(!csp.replace("'wasm-unsafe-eval'", '').includes('unsafe-eval'), 'plain unsafe-eval is not allowed');
    assert.match(csp, /worker-src 'self' blob:/, 'the library runs in a worker made from a blob');
    assert.match(csp, /connect-src 'self' https:\/\/accounts\.google\.com\/gsi\/ https:\/\/upload\.videodelivery\.net https:\/\/cloudflareinsights\.com https:\/\/tiles\.openfreemap\.org(;|$)/, 'network access stays same-origin, plus the address large videos are sent to, Google sign-in (/gsi/ only), the cookieless analytics beacon and the one host the 3D map reads its styles and tiles from');
    assert.match(csp, /script-src [^;]*https:\/\/static\.cloudflareinsights\.com/, 'the analytics script Cloudflare adds is allowed');
    assert.ok(!/script-src[^;]*'unsafe-inline'/.test(csp), 'no inline scripts');
});
