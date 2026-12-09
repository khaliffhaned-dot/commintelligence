import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';
import { feedLinks, readFeedText, findFeed, suggestSites } from '../functions/_lib/discover.js';

const PASS = 'a-site-admin-passcode-for-tests-0123456789';
const RSS = '<?xml version="1.0"?><rss><channel><title>Example Daily</title><item><title>One</title></item><item><title>Two</title></item></channel></rss>';
const resp = (body, init = {}) => ({ ok: (init.status || 200) < 400, status: init.status || 200, url: init.url || '', text: async () => body });

test('feed detection: finds the feed a page points to, and only accepts text that is really a feed with items', () => {
    assert.deepEqual(feedLinks('<link rel="alternate" type="application/rss+xml" href="/rss.xml"><link rel="stylesheet" href="/a.css">', 'https://news.example.my/'), ['https://news.example.my/rss.xml']);
    assert.deepEqual(readFeedText(RSS), { title: 'Example Daily', items: 2 });
    assert.equal(readFeedText('<html><body>Not a feed</body></html>'), null);
    assert.equal(readFeedText('<rss><channel><title>Empty</title></channel></rss>'), null);
});

test('findFeed: honours robots.txt, reports a blocked site, and returns a working feed', async () => {
    const env = makeEnv({});
    const site = (map) => async (url) => { for (const [k, v] of Object.entries(map)) if (url.endsWith(k)) return typeof v === 'function' ? v() : v; return resp('', { status: 404 }); };
    const ok = await findFeed(env, 'https://news.example.my/', site({ '/robots.txt': resp('User-agent: *\nAllow: /'), 'my/': resp('<link rel="alternate" type="application/rss+xml" href="/rss.xml">'), '/rss.xml': resp(RSS) }));
    assert.equal(ok.feedUrl, 'https://news.example.my/rss.xml'); assert.equal(ok.items, 2);
    const robots = await findFeed(makeEnv({}), 'https://closed.example.my/', site({ '/robots.txt': resp('User-agent: *\nDisallow: /') }));
    assert.match(robots.reason, /robots/);
    const blocked = await findFeed(makeEnv({}), 'https://wall.example.my/', site({ '/robots.txt': resp('', { status: 404 }), 'my/': resp('', { status: 403 }) }));
    assert.match(blocked.reason, /blocks automated/);
});

test('suggestSites: drops social platforms, non-https, private hosts, repeats and hosts already read', async () => {
    const reply = { response: JSON.stringify({ sites: [
        { name: 'Good News', url: 'https://goodnews.my/path', kind: 'news' }, { name: 'LinkedIn', url: 'https://www.linkedin.com/', kind: 'other' },
        { name: 'Facebook', url: 'https://facebook.com', kind: 'community' }, { name: 'Plain', url: 'http://plain.my', kind: 'blog' },
        { name: 'Local', url: 'https://localhost/', kind: 'blog' }, { name: 'Dup', url: 'https://goodnews.my/', kind: 'news' }, { name: 'Have', url: 'https://www.have.my/', kind: 'news' },
        { name: 'Forum', url: 'https://forum.example.my', kind: 'forum' } ] }) };
    const env = makeEnv({ ai: { run: async () => reply } });
    const out = await suggestSites(env, '', ['have.my'], 'o1');
    assert.deepEqual(out.map((s) => s.host), ['goodnews.my', 'forum.example.my']);
    assert.equal(out[0].url, 'https://goodnews.my/');
});

test('POST /api/feeds-discover: site administrator only; nothing is added to the feeds', async () => {
    const env = makeEnv({ extra: { ADMIN_PASSCODE: PASS }, ai: { run: async () => ({ response: JSON.stringify({ sites: [] }) }) } });
    const admin = await api(env, 'auth/admin', 'POST', { body: { passcode: PASS } });
    const owner = await signUp(env, { orgName: 'Customer Agency' });
    const before = env.sql.prepare('SELECT COUNT(*) AS n FROM feeds').get().n;
    assert.equal((await api(env, 'feeds-discover', 'POST', { cookie: owner.cookie, body: {} })).status, 403);
    assert.equal((await api(env, 'feeds-discover', 'POST', { cookie: '', body: {} })).status, 401);
    const r = await api(env, 'feeds-discover', 'POST', { cookie: admin.cookie, body: { focus: 'banking' } });
    assert.equal(r.status, 200); assert.deepEqual(r.body.candidates, []);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM feeds').get().n, before);
});
