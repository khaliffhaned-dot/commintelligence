import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const read = (f) => fs.readFileSync(path.join(pub, f), 'utf8').replace(/\r\n/g, '\n');

test('robots.txt: valid per RFC 9309, keeps crawlers off the API, and points at a real sitemap', () => {
    const lines = read('robots.txt').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    assert.ok(lines.every((l) => /^(User-agent|Allow|Disallow|Sitemap|Crawl-delay):\s*\S*/i.test(l)), 'only known directives: ' + lines.join(' | '));
    assert.equal(lines[0], 'User-agent: *', 'rules start with a user-agent group');
    assert.ok(lines.includes('Disallow: /api/'), 'the API is not for indexing');
    assert.ok(lines.includes('Allow: /'), 'the public pages stay open');
    const sitemaps = lines.filter((l) => /^Sitemap:/i.test(l)).map((l) => l.split(/:\s*/).slice(1).join(':'));
    assert.deepEqual(sitemaps, ['https://peranti.app/sitemap.xml'], 'an absolute URL on the official domain');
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
        if (u.pathname !== '/') assert.ok(fs.existsSync(path.join(pub, u.pathname.slice(1))), loc + ' exists in public/');
    }
    assert.ok(!locs.some((l) => l.includes('/api/')), 'nothing from the API');
});
