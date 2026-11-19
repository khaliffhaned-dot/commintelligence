import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, bizSignUp, tokenFromLink, site } from './helpers.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('clients: create, list, edit, delete with validation', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env, { orgName: 'Agency A' });
    const made = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('  Petronas  ', { industry: 'Energy & Utilities', logoUrl: PNG }) });
    assert.equal(made.status, 200);
    const list = (await api(env, 'clients', 'GET', { cookie: u.cookie })).body;
    assert.equal(list.clients.length, 1);
    assert.equal(list.clients[0].name, 'Petronas', 'whitespace is trimmed');
    assert.match(list.clients[0].logoUrl, /^\/api\/client-logo\?id=/, 'the list carries a logo address, not the image itself');
    const logo = await api(env, 'client-logo', 'GET', { cookie: u.cookie, qs: '?id=' + list.clients[0].id });
    assert.equal(logo.status, 200);

    assert.equal((await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('petronas') })).status, 409, 'names are unique, ignoring case');
    assert.equal((await api(env, 'clients', 'POST', { cookie: u.cookie, body: { name: '   ' } })).status, 400);

    const id = made.body.id;
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + id, body: { industry: 'Healthcare' } })).status, 200);
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + id, body: { logoUrl: null } })).status, 200);
    const after = (await api(env, 'clients', 'GET', { cookie: u.cookie })).body.clients[0];
    assert.equal(after.industry, 'Healthcare');
    assert.equal(after.logoUrl, undefined, 'logo removed');
    assert.equal(after.name, 'Petronas', 'untouched fields are kept');

    const two = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Maybank') });
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + two.body.id, body: { name: 'PETRONAS' } })).status, 409, 'rename cannot collide');

    assert.equal((await api(env, 'clients', 'DELETE', { cookie: u.cookie, qs: '?id=' + id })).status, 200, 'delete archives');
    assert.equal((await api(env, 'clients', 'GET', { cookie: u.cookie })).body.clients.some((c) => c.id === id), false, 'an archived client is out of the list');
    assert.equal((await api(env, 'clients', 'DELETE', { cookie: u.cookie, qs: '?id=' + id + '&permanent=1' })).status, 200);
    assert.equal((await api(env, 'clients', 'DELETE', { cookie: u.cookie, qs: '?id=' + id })).status, 404);
});

test('clients: only small inline images are accepted as logos', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env);
    for (const bad of ['javascript:alert(1)', 'https://tracker.example.com/p.png', 'data:text/html;base64,PHNjcmlwdD4=', 'data:image/svg+xml;base64,PHN2Zz4=', PNG + '"onerror="x', 'data:image/png;base64,' + 'A'.repeat(150001)]) {
        const r = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Bad ' + bad.slice(0, 8), { logoUrl: bad }) });
        assert.equal(r.status, 400, `rejected: ${bad.slice(0, 30)}`);
    }
    assert.equal((await api(env, 'clients', 'GET', { cookie: u.cookie })).body.clients.length, 0);
});

test('clients: markup in names is stored as plain text for the page to escape', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env);
    await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('<img src=x onerror=alert(1)>', { industry: 'Other' }) });
    const c = (await api(env, 'clients', 'GET', { cookie: u.cookie })).body.clients[0];
    assert.equal(c.name, '<img src=x onerror=alert(1)>', 'stored as typed; escaping happens when rendering');
});

test('clients: organisations are isolated; members can add and edit, only owners delete', async () => {
    const env = makeEnv();
    const a = await bizSignUp(env, { orgName: 'Agency A' });
    const b = await bizSignUp(env, { orgName: 'Agency B' });
    const made = await api(env, 'clients', 'POST', { cookie: a.cookie, body: site('Shared Client') });

    assert.equal((await api(env, 'clients', 'GET', { cookie: b.cookie })).body.clients.length, 0);
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: b.cookie, qs: '?id=' + made.body.id, body: { name: 'Hijacked' } })).status, 404);
    assert.equal((await api(env, 'clients', 'DELETE', { cookie: b.cookie, qs: '?id=' + made.body.id })).status, 404);
    assert.equal((await api(env, 'clients', 'POST', { cookie: b.cookie, body: site('Shared Client') })).status, 200, 'same name is fine in another organisation');

    const inv = await api(env, 'team', 'POST', { cookie: a.cookie, body: { email: 'mia@example.com' } });
    const member = await api(env, 'auth/accept-invite', 'POST', { body: { token: tokenFromLink(inv.body.link, 'invite'), name: 'Mia', password: 'member-password-1' } });
    assert.equal((await api(env, 'clients', 'GET', { cookie: member.cookie })).body.clients.length, 1, 'teammates see the same list');
    assert.equal((await api(env, 'clients', 'GET', { cookie: member.cookie })).body.canDelete, false);
    assert.equal((await api(env, 'clients', 'POST', { cookie: member.cookie, body: site('From Mia') })).status, 200);
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: member.cookie, qs: '?id=' + made.body.id, body: { industry: 'Retail & Consumer' } })).status, 200);
    assert.equal((await api(env, 'clients', 'DELETE', { cookie: member.cookie, qs: '?id=' + made.body.id })).status, 403);
    assert.equal((await api(env, 'clients', 'GET')).status, 401);
});

test('clients: importing browser-saved clients skips duplicates and bad entries, and respects the cap', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env);
    await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Existing') });
    const r = await api(env, 'clients', 'POST', { cookie: u.cookie, body: { import: [
        { name: 'Existing' }, { name: 'existing' }, { name: 'New One', industry: 'Retail & Consumer', logoUrl: PNG },
        { name: '' }, { name: 'Bad Logo', logoUrl: 'https://x.example/a.png' }, { name: 'Another' },
    ] } });
    assert.equal(r.body.added, 2);
    assert.equal(r.body.skipped, 4);
    assert.equal((await api(env, 'clients', 'GET', { cookie: u.cookie })).body.clients.length, 3);

    const many = Array.from({ length: 101 }, (_, i) => ({ name: 'C' + i }));
    assert.equal((await api(env, 'clients', 'POST', { cookie: u.cookie, body: { import: many } })).status, 400);
    const fill = Array.from({ length: 97 }, (_, i) => ({ name: 'Fill ' + i }));
    assert.equal((await api(env, 'clients', 'POST', { cookie: u.cookie, body: { import: fill } })).body.added, 97);
    assert.equal((await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('One too many') })).status, 402, 'the plan cap (Business: 100) stops further clients');
});

test('client coverage: the client name always counts, with or without a watchlist, and "all time" spans every stored story', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env);
    const c = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Petronas') });
    const now = Math.floor(Date.now() / 1000);
    const ins = env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, classified) VALUES (?,?,?,?,?,?,1)');
    ins.run('n1', 'Petronas posts record profit', 'https://x.test/1', 'S', now - 86400, now);
    ins.run('n2', 'Petronas signs LNG deal', 'https://x.test/2', 'S', now - 4 * 365 * 86400, now);
    ins.run('n3', 'Unrelated story', 'https://x.test/3', 'S', now - 3600, now);
    const cov = async (days) => (await api(env, 'client-coverage', 'GET', { cookie: u.cookie, qs: '?clientId=' + c.body.id + '&days=' + days })).body.coverage;
    assert.equal((await cov(30)).mentions, 1, 'no watchlist saved: the client name is still searched');
    // a watchlist that leaves the name out still finds the name
    await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + c.body.id, body: { watchlist: { include: ['Pertamina'] } } });
    assert.equal((await cov(30)).mentions, 1);
    assert.equal((await cov(1095)).mentions, 1, 'a four-year-old story is outside three years');
    const all = await cov(36500);
    assert.equal(all.mentions, 2, 'all time includes it');
    assert.equal(all.granularity, 'month');
    assert.ok(all.byDay.length >= 48, 'charted by month from the first mention');
});

test('client coverage: a headline that drops "of Malaysia" still counts for the client', async () => {
    const { withClientName } = await import('../functions/_lib/watchlist.js');
    assert.deepEqual(withClientName(null, 'Public Relations Practitioners Society of Malaysia').include, ['Public Relations Practitioners Society of Malaysia', 'Public Relations Practitioners Society']);
    assert.deepEqual(withClientName(null, 'Maybank Berhad').include, ['Maybank Berhad'], 'two words left is too loose to add');
    assert.deepEqual(withClientName({ include: ['PRPM'], exclude: [], competitors: [] }, 'Petronas').include, ['Petronas', 'PRPM']);
});
