import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';
import { extractBylines, isPersonName, fetchableUrl } from '../functions/_lib/bylines.js';

test('bylines: people are kept; wires, desks, outlets, handles and links are not', () => {
    for (const n of ['Kenny Mah', 'Nor Amalina Alias', "Ahmad Fadzli bin Mohd Noor", 'Tan Sri Lee', '李明华']) assert.ok(isPersonName(n), n);
    assert.deepEqual(extractBylines('<meta name="author" content="MOHD RIDZAUDDIN ROSLAN">').map((p) => p.name), ['Mohd Ridzauddin Roslan']);
    for (const n of ['Bernama', 'Business Times', 'BP 6', 'The Vibes', 'https://www.facebook.com/thevibesnewsmy', 'admin', 'Star Reporters', 'Editorial Team', 'Kenny', 'news@outlet.my']) assert.ok(!isPersonName(n), n);
});

test('bylines: read from meta tags and schema.org, split joint bylines, keep only a matching email on the outlet domain', () => {
    const html = `<head><meta content="By Kenny Mah and Aina Rahman" name="author"><meta property="article:author" content="https://facebook.com/x">
      <script type="application/ld+json">{"@graph":[{"@type":"NewsArticle","author":[{"@type":"Person","name":"Aina Rahman"},{"@type":"Organization","name":"Malay Mail"}]}]}</script></head>
      <body>Contact kenny.mah@malaymail.com or tips@malaymail.com or kenny@gmail.com</body>`;
    const p = extractBylines(html, { host: 'www.malaymail.com' });
    assert.deepEqual(p.map((x) => x.name), ['Kenny Mah', 'Aina Rahman']);
    assert.equal(p[0].email, 'kenny.mah@malaymail.com', 'own-domain address that matches the name');
    assert.equal(p[1].email, null, 'no address is guessed');
    assert.deepEqual(extractBylines('<meta name="author" content="Bernama">', { host: 'fmt.com.my' }), []);
});

test('bylines: only public web addresses are fetched, and tracking parameters are dropped', () => {
    assert.equal(fetchableUrl('https://www.kosmo.com.my/a/?utm_source=rss&#038;utm_medium=rss&id=3').href, 'https://www.kosmo.com.my/a/?id=3');
    for (const u of ['http://localhost/x', 'http://127.0.0.1/x', 'file:///etc/passwd', 'https://user:pw@x.my/', 'javascript:alert(1)', 'http://[::1]/']) assert.equal(fetchableUrl(u), null, u);
});

test('contact finder: suggests the people who wrote recent coverage, with the article as the source, and marks who is already listed', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Alpha' });
    const now = Math.floor(Date.now() / 1000);
    const add = (id, title, url, source, sector, ago) => env.sql.prepare('INSERT INTO items (id,title,url,source,published_at,fetched_at,query,classified,sector) VALUES (?,?,?,?,?,?,?,?,?)').run(id, title, url, source, now - ago, now, 'q', 1, sector);
    add('a1', 'Bank Negara holds OPR', 'https://www.malaymail.com/news/1', 'Malay Mail', 'Banking & Finance', 3600);
    add('a2', 'Ringgit firms', 'https://www.malaymail.com/news/2', 'Malay Mail', 'Banking & Finance', 7200);
    add('a3', 'Wire story', 'https://www.malaymail.com/news/3', 'Malay Mail', 'Banking & Finance', 9000);
    add('a4', 'Broken page', 'https://www.malaymail.com/news/4', 'Malay Mail', 'Banking & Finance', 9500);
    add('b1', 'Other outlet', 'https://www.thestar.com.my/x', 'The Star', 'Banking & Finance', 100);
    const pages = {
        'https://www.malaymail.com/news/1': '<meta name="author" content="Kenny Mah">',
        'https://www.malaymail.com/news/2': '<meta property="article:author" content="Kenny Mah"><meta name="author" content="Aina Rahman">',
        'https://www.malaymail.com/news/3': '<meta name="author" content="Bernama">',
    };
    const calls = [];
    const real = globalThis.fetch;
    globalThis.fetch = async (url) => { calls.push(String(url)); return pages[url] ? new Response(pages[url], { headers: { 'Content-Type': 'text/html' } }) : new Response('no', { status: String(url).endsWith('/4') ? 403 : 500 }); };
    try {
        await api(env, 'contacts', 'POST', { cookie: owner.cookie, body: { name: 'Aina Rahman', outlet: 'Malay Mail' } });
        assert.equal((await api(env, 'contact-finder', 'POST', { cookie: owner.cookie, body: { source: 'Nobody' } })).body.scanned, 0);
        const r = await api(env, 'contact-finder', 'POST', { cookie: owner.cookie, body: { source: 'Malay Mail' } });
        assert.equal(r.status, 200);
        assert.deepEqual([r.body.scanned, r.body.named, r.body.unnamed, r.body.failed, r.body.refused], [4, 2, 1, 0, 1]);
        assert.deepEqual(r.body.refusedBy, ['Malay Mail'], 'a refusing outlet is reported, not worked around');
        const [kenny, aina] = r.body.suggestions;
        assert.equal(kenny.name, 'Kenny Mah');
        assert.equal(kenny.articles.length, 2);
        assert.equal(kenny.beat, 'Banking & Finance');
        assert.equal(kenny.inList, false);
        assert.equal(aina.inList, true, 'already in the media list');
        assert.ok(!calls.includes('https://www.thestar.com.my/x'), 'only the chosen outlet is read');
        const g = await api(env, 'contact-finder', 'GET', { cookie: owner.cookie });
        assert.equal(g.body.sources[0].source, 'Malay Mail');
    } finally { globalThis.fetch = real; }
});
