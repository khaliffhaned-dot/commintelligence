import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, site } from './helpers.js';

const NOW = Math.floor(Date.now() / 1000);
let n = 0;
const seed = (env, title, sentiment = 'Neutral') => env.sql.prepare('INSERT INTO items (id,title,url,source,published_at,fetched_at,query,classified,sentiment) VALUES (?,?,?,?,?,?,?,?,?)')
    .run('t' + ++n, title, 'https://news.my/' + n, 'FMT', NOW - 600 * n, NOW, 'f', 1, sentiment);

test('the test database enforces the limits Cloudflare D1 enforces', async () => {
    const env = makeEnv();
    await assert.rejects(env.DB.prepare("SELECT 1 WHERE 'a' LIKE ?").bind('%' + 'x'.repeat(60) + '%').first(), /pattern too complex/);
    await assert.rejects(env.DB.prepare(`SELECT ${Array(101).fill('?').join(',')}`).bind(...Array(101).fill(1)).first(), /too many SQL variables/);
    assert.ok(await env.DB.prepare("SELECT 1 WHERE 'a' LIKE ?").bind('%a%').first(), 'short patterns are fine');
    assert.ok(await env.DB.prepare(`SELECT ${Array(100).fill('?').join(',')}`).bind(...Array(100).fill(1)).first(), 'exactly 100 variables is fine');
});

test('client coverage works with long organisation names (D1 refuses LIKE patterns over 50 bytes)', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    const long = 'Public Relations Practitioners Society of Malaysia';          // exactly 50 characters
    const longer = 'Persatuan Pengamal Perhubungan Awam Malaysia Berhad Sdn';    // over 50
    assert.ok(long.length >= 50 && longer.length > 50);
    seed(env, `${long} holds annual dialogue`, 'Positive');
    seed(env, `${long.toUpperCase()} elects new president`, 'Positive');
    seed(env, `${longer} announces award`, 'Neutral');
    seed(env, 'Unrelated palm oil story', 'Negative');

    const wl = { include: [long, longer, 'x'.repeat(60)], exclude: [], competitors: [{ name: 'Another Long Competitor Name Number One Here', terms: ['Another Long Competitor Name Number One Here'] }] };
    const c = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('PRSM') });
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + c.body.id, body: { watchlist: wl } })).status, 200);
    const r = await api(env, 'client-coverage', 'GET', { cookie: u.cookie, qs: '?clientId=' + c.body.id });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.coverage.mentions, 3, 'both capitalisations and the longer alias are found');
    const preview = await api(env, 'client-coverage', 'POST', { cookie: u.cookie, body: { watchlist: wl } });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.coverage.mentions, 3);
});

test('a watchlist at its limits (20 brand terms, 5 competitors with 5 terms each) stays under the 100-variable limit', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    seed(env, 'Brand term 7 in the news');
    const wl = { include: Array.from({ length: 20 }, (_, i) => `Brand term ${i}`), exclude: [], competitors: Array.from({ length: 5 }, (_, i) => ({ name: 'Rival ' + i, terms: Array.from({ length: 5 }, (_, j) => `Rival ${i} alias ${j}`) })) };
    const r = await api(env, 'client-coverage', 'POST', { cookie: u.cookie, body: { watchlist: wl } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.coverage.mentions, 1);
});

test('search finds long names too', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    const name = 'Public Relations Practitioners Society of Malaysia and its long full name';
    seed(env, `${name} speaks at forum`);
    seed(env, 'Something else entirely');
    const r = await api(env, 'search', 'GET', { cookie: u.cookie, qs: '?q=' + encodeURIComponent(name) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.news.length, 1);
    const lower = await api(env, 'search', 'GET', { cookie: u.cookie, qs: '?q=' + encodeURIComponent('PUBLIC RELATIONS practitioners') });
    assert.equal(lower.body.news.length, 1, 'case-insensitive');
    const special = await api(env, 'search', 'GET', { cookie: u.cookie, qs: '?q=' + encodeURIComponent('100%_x') });
    assert.equal(special.body.news.length, 0, '% and _ are ordinary characters');
    assert.equal((await api(env, 'search', 'GET', { cookie: u.cookie, qs: '?q=a' })).status, 400);
});

test('AI drafts are grounded in real stored headlines (the grounding query used a table that does not exist)', async () => {
    let seen;
    const env = makeEnv({ ai: { run: async (_m, input) => { seen = input; return { response: { ok: true } }; } } });
    const u = await signUp(env);
    seed(env, 'Maybank reports record quarterly profit');
    seed(env, 'Palm oil exports rise in October');
    const r = await api(env, 'ai', 'POST', { cookie: u.cookie, body: { prompt: 'Write a statement about the Maybank profit announcement' } });
    assert.equal(r.status, 200);
    assert.equal(r.body.grounded > 0, true, 'headlines were found');
    const system = seen.messages[0].content;
    assert.match(system, /Maybank reports record quarterly profit/);
    assert.match(system, /Palm oil exports rise in October/, 'the newest headlines are included too');
});
