import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeEntities } from '../functions/_lib/intel.js';
import { parseRss } from '../functions/_lib/intel.js';
import { isRoutineAlert } from '../functions/_lib/routine.js';
import { clusterHeadlines } from '../functions/_lib/cluster.js';
import { api, makeEnv, signUp } from './helpers.js';

test('every HTML entity is decoded on ingest, including numeric ones and doubly encoded ones', () => {
    assert.equal(decodeEntities('Minister&#8217;s plan &amp; budget &#8211; &quot;key&quot;'), 'Minister’s plan & budget – "key"');
    assert.equal(decodeEntities('Tom &amp;amp; Jerry'), 'Tom & Jerry', 'encoded twice');
    assert.equal(decodeEntities('&#x2019;'), '’'); assert.equal(decodeEntities('a &unknown; b'), 'a &unknown; b'); assert.equal(decodeEntities('&#99999999;'), '&#99999999;');
    const xml = '<rss><channel><item><title>Najib&amp;#8217;s case &amp;#8211; verdict</title><link>https://x.my/1</link><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>';
    assert.equal(parseRss(xml, 5, 'X')[0].title, 'Najib’s case – verdict');
});

test('routine weather and traffic bulletins are flagged, and anything that reports consequences is not', () => {
    for (const t of ['Ribut petir, hujan lebat di Selangor hingga 6 petang', 'MetMalaysia warns of thunderstorms in six states', 'Thunderstorm Warning: Perak, Pahang', 'Trafik sesak di Lebuhraya PLUS', 'Amaran cuaca buruk: 5 negeri'])
        assert.equal(isRoutineAlert(t), true, t);
    for (const t of ['Two dead as flash floods hit Kuantan after heavy rain', 'Banjir kilat melanda Shah Alam, 200 dipindahkan', 'Maybank raises rates', 'Thunderstorm damages 40 homes in Perak'])
        assert.equal(isRoutineAlert(t), false, t);
});

test('the same event in two languages or from a wire groups under one parent, and unrelated stories do not', () => {
    const t = 1_800_000_000;
    const rows = [
        { id: 'a', title: 'Petronas posts RM25.3bil profit for 2026, Tengku Taufik says', source: 'The Star', url: 'https://s/1', publishedAt: t },
        { id: 'b', title: 'Petronas catat untung RM25.3bil bagi 2026, kata Tengku Taufik', source: 'Berita Harian', url: 'https://b/1', publishedAt: t - 3600 },
        { id: 'c', title: 'Petronas profit RM25.3bil in 2026 - Tengku Taufik', source: 'Bernama', url: 'https://n/1', publishedAt: t - 7200 },
        { id: 'd', title: 'Maybank raises fixed deposit rates to 3.1 per cent', source: 'NST', url: 'https://n/2', publishedAt: t - 60 },
        { id: 'e', title: 'Petronas to build new plant in Sarawak', source: 'FMT', url: 'https://f/1', publishedAt: t - 90 },
    ];
    const out = clusterHeadlines(rows);
    const lead = out.find((r) => r.id === 'a');
    assert.equal(lead.relatedCount, 2); assert.ok(lead.clusterId); assert.deepEqual(lead.relatedArticles.map((x) => x.source).sort(), ['Berita Harian', 'Bernama']);
    assert.equal(out.length, 3, 'the bank story and the plant story stay separate');
    assert.equal(out.find((r) => r.id === 'd').relatedCount, 0);
});

test('/api/feed: routine bulletins are hidden on request and counted, grouping is counted, and a client scope keeps only its own headlines', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Alpha' }), other = await signUp(env, { orgName: 'Beta' });
    const now = Math.floor(Date.now() / 1000);
    env.sql.prepare('INSERT INTO clients (id, org_id, name, industry, created_at, updated_at) VALUES (?,?,?,?,?,?)').run('c1', owner.org.id, 'Zorblax', 'Retail', now, now);
    const put = (id, title, src) => env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, classified) VALUES (?,?,?,?,?,?,0)').run(id, title, 'https://x.my/' + id, src, now - 100, now);
    put('1', 'Zorblax opens a new store in Ipoh', 'The Star'); put('2', 'Ribut petir, hujan lebat di Selangor', 'Bernama'); put('3', 'Maybank raises rates', 'NST'); put('4', 'Thunderstorm Warning: Perak, Pahang', 'FMT');
    const all = await api(env, 'feed', 'GET', { cookie: owner.cookie, qs: '?limit=50' });
    assert.equal(all.body.items.length, 4); assert.equal(all.body.items.find((i) => i.id === '2').routine, true);
    const hid = await api(env, 'feed', 'GET', { cookie: owner.cookie, qs: '?limit=50&routine=hide' });
    assert.deepEqual([hid.body.items.length, hid.body.hiddenRoutine], [2, 2]);
    const mine = await api(env, 'feed', 'GET', { cookie: owner.cookie, qs: '?clientId=c1&routine=hide' });
    assert.deepEqual(mine.body.items.map((i) => i.id), ['1']); assert.equal(mine.body.scope, 'client');
    assert.equal((await api(env, 'feed', 'GET', { cookie: other.cookie, qs: '?clientId=c1' })).status, 404, 'not their client');
});

test('the Monitor feed screen: one compact top bar, a single search line with inline voice, a scope toggle, an exclude pill and three-zone cards that open a slide-over', async () => {
    const fs = await import('node:fs');
    const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    for (const s of ['monitor-topbar', 'monitor-search-row', 'Direct Client Mentions', 'Broad Location / Topic', 'Exclude Weather/Alerts', 'monitor-card__meta', 'monitor-card__body', 'monitor-card__actions',
        'data-open-claim', 'data-open-draft', 'data-related-toggle', 'Ask in plain words across EN, BM, 中文, தமிழ்', 'routine weather hidden', 'duplicate'])
        assert.ok(app.includes(s), s);
    assert.ok(app.includes('id="nl-query" data-voice'), 'the search box is still a voice field');
    const drawer = fs.readFileSync(new URL('../evidence-drawer.ts', import.meta.url), 'utf8');
    for (const s of ['openActionDrawer', 'Check as claim', 'Draft response', '/api/claim', '/api/draft']) assert.ok(drawer.includes(s), s);
    assert.ok(!/innerHTML/.test(drawer), 'the drawer is built with DOM calls only');
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    for (const s of ['-webkit-line-clamp: 2', 'font-variant-numeric: tabular-nums', '.evd--narrow { width: 420px; }', 'Noto Sans Tamil']) assert.ok(css.includes(s), s);
    const { langOf } = await import('../lang-guess.ts');
    assert.deepEqual(['The minister said so', 'Menteri kata kerajaan akan umum', '部长表示', 'அமைச்சர் கூறினார்'].map(langOf), ['en', 'ms', 'zh', 'ta']);
});
