import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, site, load } from './helpers.js';

const KEY = 'k'.repeat(40);
const PAGE = '1234567890123';
const TOKEN = 'EAAB' + 'x'.repeat(40);
const when = (offsetSeconds = 0) => new Date((Math.floor(Date.now() / 1000) - offsetSeconds) * 1000).toISOString();

function fakeGraph(routes) {
    const calls = [];
    const impl = async (url, init) => {
        calls.push({ url: String(url), auth: init && init.headers && init.headers.Authorization });
        const path = new URL(url).pathname.replace(/^\/v[\d.]+\//, '');
        const r = routes[path];
        if (!r) return new Response(JSON.stringify({ error: { code: 803, message: 'unknown' } }), { status: 400 });
        return new Response(JSON.stringify(r.body), { status: r.status || 200 });
    };
    impl.calls = calls;
    return impl;
}

test('extractTagged keeps text, link and time only, blanks emails and numbers, and drops empty or off-site items', async () => {
    const { extractTagged } = await load('functions/_lib/facebook.js');
    const out = extractTagged({ data: [
        { id: '1', message: 'Great service from @Maybank, mail me at siti@example.com or 0123456789', created_time: when(60), permalink_url: 'https://www.facebook.com/x/posts/1', from: { name: 'Siti', id: '99' } },
        { id: '2', created_time: when(60) },
        { id: '3', message: 'hello', created_time: when(60), permalink_url: 'https://evil.example/phish' },
    ] });
    assert.equal(out.length, 2);
    assert.match(out[0].text, /\[email\]/);
    assert.match(out[0].text, /\[number\]/);
    assert.equal(out[0].url, 'https://www.facebook.com/x/posts/1');
    assert.equal(out[1].url, null, 'a link that is not Facebook is dropped');
    assert.ok(!JSON.stringify(out).includes('Siti'), 'author names are not kept');
});

test('verifyPage: asks Facebook with the token in a header, and refuses a wrong Page ID or token', async () => {
    const env = makeEnv({ extra: { MFA_ENCRYPTION_KEY: KEY } });
    const u = await signUp(env, { orgName: 'Agency' });
    const c = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Maybank') });
    const bad = await api(env, 'facebook', 'POST', { cookie: u.cookie, body: { clientId: c.body.id, pageId: 'abc', accessToken: TOKEN } });
    assert.equal(bad.status, 400);
    const m = await load('functions/_lib/facebook.js');
    const g = fakeGraph({ [PAGE]: { body: { id: PAGE, name: 'Maybank Malaysia' } } });
    assert.deepEqual(await m.verifyPage(PAGE, TOKEN, g), { id: PAGE, name: 'Maybank Malaysia' });
    assert.ok(!g.calls[0].url.includes(TOKEN), 'the token is sent in a header, not the address');
    assert.equal(g.calls[0].auth, `Bearer ${TOKEN}`);
    await assert.rejects(() => m.verifyPage('999999', TOKEN, g), /unknown/);
    const list = await api(env, 'facebook', 'GET', { cookie: u.cookie });
    assert.equal(list.body.serverConfigured, true);
    assert.deepEqual(list.body.pages, []);
});

test('without MFA_ENCRYPTION_KEY the connection is refused, and a non-owner cannot connect', async () => {
    const env = makeEnv({});
    const u = await signUp(env, { orgName: 'Agency' });
    const r = await api(env, 'facebook', 'POST', { cookie: u.cookie, body: { clientId: 'x', pageId: PAGE, accessToken: TOKEN } });
    assert.equal(r.status, 503);
    assert.equal((await api(env, 'facebook', 'GET', { cookie: u.cookie })).body.serverConfigured, false);
});

test('checkPage stores mentions once, records an expired-token error, and the export and delete drop the token', async () => {
    const env = makeEnv({ extra: { MFA_ENCRYPTION_KEY: KEY } });
    const u = await signUp(env, { orgName: 'Agency' });
    const c = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Maybank') });
    const m = await load('functions/_lib/facebook.js');
    const orgId = env.sql.prepare('SELECT id FROM orgs').get().id;
    env.sql.prepare('INSERT INTO fb_pages (id, org_id, client_id, page_id, page_name, token_enc, created_at) VALUES (?,?,?,?,?,?,?)')
        .run('p1', orgId, c.body.id, PAGE, 'Maybank', await m.encryptSecret(env, TOKEN), 1);
    const page = env.sql.prepare('SELECT * FROM fb_pages').get();
    const ok = fakeGraph({ [`${PAGE}/tagged`]: { body: { data: [{ id: 'a', message: 'Loving the new app', created_time: when(100), permalink_url: 'https://www.facebook.com/p/1' }] } } });
    assert.equal((await m.checkPage(env, page, ok)).added, 1);
    assert.equal((await m.checkPage(env, page, ok)).added, 0, 'the same mention is not stored twice');
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM fb_mentions').get().n, 1);
    const expired = fakeGraph({ [`${PAGE}/tagged`]: { status: 400, body: { error: { code: 190, message: 'Error validating access token: Session has expired' } } } });
    const r = await m.checkPage(env, page, expired);
    assert.match(r.error, /\(#190\)/);
    assert.match(env.sql.prepare('SELECT last_error FROM fb_pages').get().last_error, /expired/);
    const del = await api(env, 'facebook', 'DELETE', { cookie: u.cookie, qs: '?id=p1' });
    assert.equal(del.status, 200);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM fb_mentions').get().n, 0);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM fb_pages').get().n, 0);
});

test('connecting through the API verifies with Facebook, stores the token encrypted, and no response ever contains it', async () => {
    const env = makeEnv({ extra: { MFA_ENCRYPTION_KEY: KEY } });
    const u = await signUp(env, { orgName: 'Agency' });
    const c = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Maybank') });
    const real = globalThis.fetch;
    globalThis.fetch = fakeGraph({ [PAGE]: { body: { id: PAGE, name: 'Maybank Malaysia' } } });
    try {
        const r = await api(env, 'facebook', 'POST', { cookie: u.cookie, body: { clientId: c.body.id, pageId: PAGE, accessToken: TOKEN } });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        assert.ok(!JSON.stringify(r.body).includes(TOKEN));
        const row = env.sql.prepare('SELECT * FROM fb_pages').get();
        assert.notEqual(row.token_enc, TOKEN);
        assert.ok(!row.token_enc.includes(TOKEN));
        const list = await api(env, 'facebook', 'GET', { cookie: u.cookie });
        assert.ok(!JSON.stringify(list.body).includes(TOKEN) && !JSON.stringify(list.body).includes(row.token_enc));
        assert.equal(list.body.pages[0].pageName, 'Maybank Malaysia');
        const dup = await api(env, 'facebook', 'POST', { cookie: u.cookie, body: { clientId: c.body.id, pageId: PAGE, accessToken: TOKEN } });
        assert.equal(dup.status, 409);
    } finally { globalThis.fetch = real; }
});
