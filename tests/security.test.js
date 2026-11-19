import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, tokenFromLink, load, site } from './helpers.js';

const NOW = () => Math.floor(Date.now() / 1000);
const login = (env, email, password, headers = {}) => api(env, 'auth/login', 'POST', { body: { email, password }, headers });
const audit = async (env, cookie) => (await api(env, 'audit', 'GET', { cookie })).body.entries;

async function addMember(env, owner, email = 'mia@example.com') {
    const inv = await api(env, 'team', 'POST', { cookie: owner.cookie, body: { email, role: 'member' } });
    const acc = await api(env, 'auth/accept-invite', 'POST', { body: { token: tokenFromLink(inv.body.link, 'invite'), name: 'Mia', password: 'member-password-1' } });
    return { email, password: 'member-password-1', cookie: acc.cookie, id: env.sql.prepare('SELECT id FROM users WHERE email = ?').get(email).id };
}

test('audit log: sign-ins, team changes and deletions are recorded per organisation, readable only by owners, with masked addresses and no secrets', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Agency A' });
    const b = await signUp(env, { orgName: 'Agency B' });
    const member = await addMember(env, a);

    assert.equal((await login(env, a.email, 'wrong-password-1')).status, 401);
    assert.equal((await login(env, 'nobody@example.com', 'wrong-password-1')).status, 401);
    const ok = await login(env, a.email, a.password);
    assert.equal(ok.status, 200);
    const c = (await api(env, 'clients', 'POST', { cookie: a.cookie, body: site('Maybank') })).body.id;
    assert.equal((await api(env, 'clients', 'DELETE', { cookie: a.cookie, qs: '?id=' + c })).status, 200);
    assert.equal((await api(env, 'clients', 'DELETE', { cookie: a.cookie, qs: '?id=' + c + '&permanent=1' })).status, 200);
    await api(env, 'team', 'POST', { cookie: a.cookie, body: { resetFor: member.id } });
    await api(env, 'team', 'DELETE', { cookie: a.cookie, qs: '?userId=' + member.id });

    const entries = await audit(env, a.cookie);
    const actions = entries.map((e) => e.action);
    for (const want of ['account.created', 'team.invite', 'team.joined', 'login.failed', 'login.success', 'client.delete', 'team.reset_link', 'team.remove']) assert.ok(actions.includes(want), 'missing ' + want + ' in ' + actions);
    assert.equal(entries.find((e) => e.action === 'client.delete').target, 'Maybank');
    assert.equal(entries.find((e) => e.action === 'team.remove').target, 'mia@example.com');
    assert.equal(entries.filter((e) => e.action === 'login.failed').length, 1, 'only a failure for a real account is recorded in its organisation');
    assert.ok(entries.every((e) => !e.ip || /\.x$/.test(e.ip)), 'addresses are masked: ' + entries.map((e) => e.ip));
    const everything = JSON.stringify(entries);
    assert.ok(!everything.includes(a.password) && !/token|invite=|reset=/i.test(everything.replace(/team\.invite|invite_cancelled|reset_link/g, '')), 'no passwords or tokens in the log');
    assert.deepEqual(entries.map((e) => e.createdAt), [...entries.map((e) => e.createdAt)].sort((x, y) => y - x), 'newest first');

    assert.equal((await api(env, 'audit', 'GET', { cookie: member.cookie })).status, 401, 'a removed member is signed out');
    const m2 = await addMember(env, a, 'zed@example.com');
    assert.equal((await api(env, 'audit', 'GET', { cookie: m2.cookie })).status, 403, 'members cannot read the log');
    assert.equal((await api(env, 'audit', 'GET', {})).status, 401);
    const bLog = await audit(env, b.cookie);
    assert.ok(bLog.every((e) => !['client.delete', 'team.remove'].includes(e.action)), 'another organisation sees none of it');
});

test('audit log: paging and retention', async () => {
    const env = makeEnv();
    const a = await signUp(env);
    const org = a.org.id;
    const ins = env.sql.prepare("INSERT INTO audit_log (id, org_id, action, created_at) VALUES (?,?,?,?)");
    const now = NOW();
    for (let i = 0; i < 130; i++) ins.run('e' + i, org, 'x.' + i, now - 1000 - i);
    const first = (await api(env, 'audit', 'GET', { cookie: a.cookie })).body;
    assert.equal(first.entries.length, 100);
    assert.equal(first.hasMore, true);
    const next = (await api(env, 'audit', 'GET', { cookie: a.cookie, qs: '?before=' + first.entries.at(-1).createdAt })).body;
    assert.ok(next.entries.length >= 30 && next.entries.every((e) => e.createdAt < first.entries.at(-1).createdAt));

    ins.run('old', org, 'ancient', now - 401 * 86400);
    const { pruneExpired } = await load('functions/_lib/auth.js');
    await pruneExpired(env);
    assert.equal(env.sql.prepare("SELECT COUNT(*) n FROM audit_log WHERE id = 'old'").get().n, 0, 'entries past the retention period are deleted');
    assert.equal(env.sql.prepare("SELECT COUNT(*) n FROM audit_log WHERE id = 'e5'").get().n, 1);
});

test('sessions: list devices, sign one out, sign out the others; only your own; the public profile leaks nothing internal', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Agency A' });
    const b = await signUp(env, { orgName: 'Agency B' });
    const phone = await login(env, a.email, a.password, { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Safari/604.1' });
    const laptop = await login(env, a.email, a.password, { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/120.0 Safari/537.36' });

    const list = (await api(env, 'sessions', 'GET', { cookie: laptop.cookie })).body.sessions;
    assert.equal(list.length, 3, 'sign-up plus two sign-ins');
    assert.equal(list.filter((s) => s.current).length, 1);
    assert.ok(list.some((s) => s.device === 'Chrome on Windows'));
    assert.ok(list.some((s) => s.device === 'Safari on iOS'));
    assert.ok(list.every((s) => /^[0-9a-f]{16}$/.test(s.id) && /\.x$/.test(s.ip)));
    assert.ok(!JSON.stringify(list).includes(laptop.cookie.split('=')[1]), 'the token is never shown');

    // another person's sessions are invisible and cannot be ended
    const bList = (await api(env, 'sessions', 'GET', { cookie: b.cookie })).body.sessions;
    assert.equal(bList.length, 1);
    assert.equal((await api(env, 'sessions', 'DELETE', { cookie: b.cookie, qs: '?id=' + list[0].id })).status, 404);
    assert.equal((await api(env, 'sessions', 'DELETE', { cookie: laptop.cookie, qs: '?id=nothex' })).status, 400);
    assert.equal((await api(env, 'sessions', 'DELETE', { cookie: laptop.cookie })).status, 400);

    // end the phone
    const phoneId = list.find((s) => s.device === 'Safari on iOS').id;
    assert.equal((await api(env, 'sessions', 'DELETE', { cookie: laptop.cookie, qs: '?id=' + phoneId })).status, 200);
    assert.equal((await api(env, 'clients', 'GET', { cookie: phone.cookie })).status, 401, 'the revoked device is signed out at once');

    // sign out everything else
    const out = await api(env, 'sessions', 'DELETE', { cookie: laptop.cookie, qs: '?others=1' });
    assert.equal(out.body.ended, 1);
    assert.equal((await api(env, 'clients', 'GET', { cookie: a.cookie })).status, 401);
    assert.equal((await api(env, 'clients', 'GET', { cookie: laptop.cookie })).status, 200, 'this device stays signed in');

    const me = (await api(env, 'auth/me', 'GET', { cookie: laptop.cookie })).body;
    assert.deepEqual(Object.keys(me).sort(), ['authenticated', 'emailEnabled', 'org', 'role', 'user']);
    const log = (await audit(env, laptop.cookie)).map((e) => e.action);
    assert.ok(log.includes('session.revoked'));
});

test('sessions slide with use, stop at an absolute limit, and refresh the cookie', async () => {
    const env = makeEnv();
    const a = await signUp(env);
    const hash = () => env.sql.prepare('SELECT * FROM sessions').get();
    const now = NOW(), DAY = 86400;

    // used within the hour: nothing is written
    const before = hash();
    await api(env, 'clients', 'GET', { cookie: a.cookie });
    assert.deepEqual(hash(), before, 'a request right after sign-in writes nothing');

    // 2 hours since last use, 10 days left: slides out to 30 days and the cookie is refreshed
    env.sql.prepare('UPDATE sessions SET last_used_at = ?, expires_at = ?').run(now - 7200, now + 10 * DAY);
    const res = await api(env, 'clients', 'GET', { cookie: a.cookie });
    assert.equal(res.status, 200);
    assert.ok(res.cookie && res.cookie.startsWith('session='), 'the response renews the cookie');
    const s = hash();
    assert.ok(Math.abs(s.expires_at - (now + 30 * DAY)) < 5, 'extended to 30 days from now');
    assert.ok(s.last_used_at >= now - 1);

    // plenty of time left: last use is recorded but expiry is not rewritten
    env.sql.prepare('UPDATE sessions SET last_used_at = ?, expires_at = ?').run(now - 7200, now + 25 * DAY);
    const calm = await api(env, 'clients', 'GET', { cookie: a.cookie });
    assert.equal(calm.cookie, null, 'no cookie churn');
    assert.equal(hash().expires_at, now + 25 * DAY);

    // absolute limit: 85 days old, 1 day left -> extended only to day 90
    env.sql.prepare('UPDATE sessions SET created_at = ?, last_used_at = ?, expires_at = ?').run(now - 85 * DAY, now - 7200, now + DAY);
    await api(env, 'clients', 'GET', { cookie: a.cookie });
    assert.ok(Math.abs(hash().expires_at - (now + 5 * DAY)) < 5, 'capped at 90 days from sign-in');

    // 91 days old: dead even though it has not "expired"
    env.sql.prepare('UPDATE sessions SET created_at = ?, expires_at = ?').run(now - 91 * DAY, now + 20 * DAY);
    assert.equal((await api(env, 'clients', 'GET', { cookie: a.cookie })).status, 401);
    const { pruneExpired } = await load('functions/_lib/auth.js');
    await pruneExpired(env);
    assert.equal(env.sql.prepare('SELECT COUNT(*) n FROM sessions').get().n, 0, 'and it is cleaned up');
});

test('passwords: with a pepper new accounts use it, old accounts upgrade at sign-in, and a missing pepper fails closed', async () => {
    const PEPPER = 'a-long-random-pepper-value-123';
    const env = makeEnv();
    const legacy = await signUp(env, { orgName: 'Old' });
    const version = (email) => env.sql.prepare('SELECT hash_version v, password_hash h FROM users WHERE email = ?').get(email);
    assert.equal(version(legacy.email).v, 0, 'no pepper configured: unchanged behaviour');
    assert.equal((await login(env, legacy.email, legacy.password)).status, 200);

    env.PASSWORD_PEPPER = 'too-short';
    assert.equal(version((await signUp(env)).email).v, 0, 'a pepper under 16 characters is ignored, not half-used');

    env.PASSWORD_PEPPER = PEPPER;
    const fresh = await signUp(env, { orgName: 'New' });
    assert.equal(version(fresh.email).v, 1, 'new accounts are peppered');
    assert.equal((await login(env, fresh.email, fresh.password)).status, 200);
    assert.equal((await login(env, fresh.email, 'wrong-password-123')).status, 401);

    const oldHash = version(legacy.email).h;
    assert.equal((await login(env, legacy.email, 'wrong-password-123')).status, 401);
    assert.equal(version(legacy.email).v, 0, 'a failed sign-in upgrades nothing');
    assert.equal((await login(env, legacy.email, legacy.password)).status, 200, 'the old account still signs in...');
    assert.equal(version(legacy.email).v, 1, '...and is upgraded');
    assert.notEqual(version(legacy.email).h, oldHash);
    assert.equal((await login(env, legacy.email, legacy.password)).status, 200, 'and signs in again afterwards');

    // password reset also uses the pepper
    const user = env.sql.prepare('SELECT id FROM users WHERE email = ?').get(fresh.email);
    const { createToken } = await load('functions/_lib/tokens.js');
    const token = await createToken(env, user.id, 'reset');
    assert.equal((await api(env, 'auth/reset', 'POST', { body: { token, password: 'brand-new-password-9' } })).status, 200);
    assert.equal(version(fresh.email).v, 1);
    assert.equal((await login(env, fresh.email, 'brand-new-password-9')).status, 200);

    // losing the pepper must lock peppered accounts out, not silently accept anything
    delete env.PASSWORD_PEPPER;
    assert.equal((await login(env, fresh.email, 'brand-new-password-9')).status, 401, 'fail closed');
    env.PASSWORD_PEPPER = PEPPER;
    assert.equal((await login(env, fresh.email, 'brand-new-password-9')).status, 200, 'and it works again once restored');
});

test('admin passcode: per-address limit, a generous site-wide cap that is audited, and success is recorded', async () => {
    const env = makeEnv({ extra: { ADMIN_PASSCODE: 'correct-horse-battery' } });
    const admin = (code, ip) => api(env, 'auth/admin', 'POST', { body: { passcode: code }, headers: { 'CF-Connecting-IP': ip } });

    for (let i = 0; i < 5; i++) assert.equal((await admin('nope', '9.9.9.9')).status, 401);
    assert.equal((await admin('nope', '9.9.9.9')).status, 429, 'five guesses per address');
    assert.equal((await admin('correct-horse-battery', '9.9.9.9')).status, 429, 'even the right one, from a locked address');
    const ok = await admin('correct-horse-battery', '8.8.8.8');
    assert.equal(ok.status, 200);
    assert.equal(ok.body.role, 'owner');

    // the site-wide cap: an attacker using many addresses cannot lock the owner out with a handful of guesses
    const ins = env.sql.prepare("INSERT INTO auth_attempts (key, ts) VALUES ('admin-global', ?)");
    const now = NOW();
    env.sql.prepare("DELETE FROM auth_attempts WHERE key = 'admin-global'").run();
    for (let i = 0; i < 100; i++) ins.run(now - 10);
    assert.equal((await admin('correct-horse-battery', '7.7.7.7')).status, 200, '100 attempts in the hour is not yet a lockout');
    for (let i = 0; i < 25; i++) ins.run(now - 10);
    assert.equal((await admin('correct-horse-battery', '6.6.6.6')).status, 429, 'past the cap it refuses');
    assert.equal(env.sql.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'admin.locked' AND org_id = 'system'").get().n, 1, 'the lockout is recorded once');
    await admin('correct-horse-battery', '6.6.6.7');
    assert.equal(env.sql.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'admin.locked'").get().n, 1, 'not once per refused request');

    assert.ok(env.sql.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'admin.login'").get().n >= 2, 'admin sign-ins appear in the admin workspace log');
    assert.ok(env.sql.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'admin.failed' AND org_id = 'system'").get().n >= 5);
});
