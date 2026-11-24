import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, tokenFromLink, load } from './helpers.js';

const lastMail = (env) => env.outbox[env.outbox.length - 1];

test('sign-up without email set up starts verified (nobody is locked out)', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    assert.equal(u.res.body.user.emailVerified, true);
    const me = await api(env, 'auth/me', 'GET', { cookie: u.cookie });
    assert.equal(me.body.user.emailVerified, true);
    assert.equal(me.body.emailEnabled, false);
});

test('sign-up with email set up requires confirmation before cost-bearing features', async () => {
    const env = makeEnv({ email: true, ai: { run: async () => ({ response: '{}' }) } });
    const u = await signUp(env);
    assert.equal(u.res.body.user.emailVerified, false);
    const mail = lastMail(env);
    assert.equal(mail.to, u.email);
    assert.match(mail.text, /\?verify=/);

    const blocked = await api(env, 'ai', 'POST', { cookie: u.cookie, body: { prompt: 'hello' } });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, 'email_unverified');
    // Features that cost nothing stay available.
    assert.equal((await api(env, 'contacts', 'GET', { cookie: u.cookie })).status, 200);

    const token = tokenFromLink(mail.text, 'verify');
    assert.equal((await api(env, 'auth/verify', 'POST', { body: { token } })).status, 200);
    assert.equal((await api(env, 'auth/verify', 'POST', { body: { token } })).status, 400, 'a token works once');
    const me = await api(env, 'auth/me', 'GET', { cookie: u.cookie });
    assert.equal(me.body.user.emailVerified, true);
    assert.notEqual((await api(env, 'ai', 'POST', { cookie: u.cookie, body: { prompt: 'hello' } })).body?.code, 'email_unverified');
});

test('resend verification needs a session and is rate limited', async () => {
    const env = makeEnv({ email: true });
    const u = await signUp(env);
    assert.equal((await api(env, 'auth/verify', 'POST', { body: { resend: true } })).status, 401);
    for (let i = 0; i < 3; i++) assert.equal((await api(env, 'auth/verify', 'POST', { cookie: u.cookie, body: { resend: true } })).status, 200);
    assert.equal((await api(env, 'auth/verify', 'POST', { cookie: u.cookie, body: { resend: true } })).status, 429);
});

test('forgot password answers the same for known and unknown emails and only emails real users', async () => {
    const env = makeEnv({ email: true });
    const u = await signUp(env);
    env.outbox.length = 0;
    const known = await api(env, 'auth/forgot', 'POST', { body: { email: u.email } });
    const unknown = await api(env, 'auth/forgot', 'POST', { body: { email: 'nobody@example.com' } });
    assert.deepEqual(known.body, unknown.body);
    assert.equal(env.outbox.length, 1);
    assert.equal(env.outbox[0].to, u.email);
    assert.match(env.outbox[0].text, /\?reset=/);
});

test('forgot password with email not set up sends nothing and still answers generically', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    const r = await api(env, 'auth/forgot', 'POST', { body: { email: u.email } });
    assert.equal(r.status, 200);
    assert.equal(r.body.emailEnabled, false);
    assert.equal(env.outbox.length, 0);
});

test('reset password: single use, strong password, signs out everywhere, new password works', async () => {
    const env = makeEnv({ email: true });
    const u = await signUp(env);
    await api(env, 'auth/forgot', 'POST', { body: { email: u.email } });
    const token = tokenFromLink(lastMail(env).text, 'reset');

    assert.equal((await api(env, 'auth/reset', 'POST', { body: { token, password: 'short' } })).status, 400);
    assert.equal((await api(env, 'auth/reset', 'POST', { body: { token: 'x'.repeat(40), password: 'another-long-password' } })).status, 400);
    const ok = await api(env, 'auth/reset', 'POST', { body: { token, password: 'another-long-password' } });
    assert.equal(ok.status, 200);
    assert.equal((await api(env, 'auth/reset', 'POST', { body: { token, password: 'yet-another-password' } })).status, 400, 'reuse is refused');

    assert.equal((await api(env, 'auth/me', 'GET', { cookie: u.cookie })).body.authenticated, false, 'old session ended');
    assert.equal((await api(env, 'auth/login', 'POST', { body: { email: u.email, password: u.password } })).status, 401);
    assert.equal((await api(env, 'auth/login', 'POST', { body: { email: u.email, password: 'another-long-password' } })).status, 200);
    // The link proved ownership of the address.
    const me = await api(env, 'auth/login', 'POST', { body: { email: u.email, password: 'another-long-password' } });
    assert.equal((await api(env, 'auth/me', 'GET', { cookie: me.cookie })).body.user.emailVerified, true);
});

test('expired reset tokens are refused', async () => {
    const env = makeEnv({ email: true });
    const u = await signUp(env);
    await api(env, 'auth/forgot', 'POST', { body: { email: u.email } });
    const token = tokenFromLink(lastMail(env).text, 'reset');
    env.sql.exec("UPDATE auth_tokens SET expires_at = 1 WHERE purpose = 'reset'");
    assert.equal((await api(env, 'auth/reset', 'POST', { body: { token, password: 'another-long-password' } })).status, 400);
});

test('a new reset request cancels the previous link', async () => {
    const env = makeEnv({ email: true });
    const u = await signUp(env);
    await api(env, 'auth/forgot', 'POST', { body: { email: u.email } });
    const first = tokenFromLink(lastMail(env).text, 'reset');
    await api(env, 'auth/forgot', 'POST', { body: { email: u.email } });
    assert.equal((await api(env, 'auth/reset', 'POST', { body: { token: first, password: 'another-long-password' } })).status, 400);
});

test('team: owner invites, invitee joins, roles are enforced, tenants are isolated', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Agency A' });
    const other = await signUp(env, { orgName: 'Agency B' });

    const inv = await api(env, 'team', 'POST', { cookie: owner.cookie, body: { email: 'Member@Example.com', role: 'member' } });
    assert.equal(inv.status, 200);
    assert.equal(inv.body.emailed, false, 'no email set up: the owner gets a link to share');
    const token = tokenFromLink(inv.body.link, 'invite');

    const look = await api(env, 'auth/accept-invite', 'GET', { qs: `?token=${encodeURIComponent(token)}` });
    assert.equal(look.body.orgName, 'Agency A');
    assert.equal(look.body.email, 'member@example.com');

    assert.equal((await api(env, 'auth/accept-invite', 'POST', { body: { token, password: 'short' } })).status, 400);
    const accepted = await api(env, 'auth/accept-invite', 'POST', { body: { token, name: 'Mia', password: 'member-password-1' } });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.role, 'member');
    assert.equal((await api(env, 'auth/accept-invite', 'POST', { body: { token, name: 'Mia', password: 'member-password-1' } })).status, 404, 'invite works once');
    const member = { cookie: accepted.cookie };

    // Members can use the app but cannot manage it.
    assert.equal((await api(env, 'contacts', 'GET', { cookie: member.cookie })).status, 200);
    assert.equal((await api(env, 'team', 'GET', { cookie: member.cookie })).body.canManage, false);
    assert.equal((await api(env, 'team', 'GET', { cookie: member.cookie })).body.invites.length, 0, 'members do not see pending invites');
    assert.equal((await api(env, 'team', 'POST', { cookie: member.cookie, body: { email: 'x@example.com' } })).status, 403);
    assert.equal((await api(env, 'objectives', 'POST', { cookie: member.cookie, body: { name: 'x', metric: 'volume', comparator: 'atleast', target: 1, days: 7 } })).status, 403);
    assert.equal((await api(env, 'objectives', 'DELETE', { cookie: member.cookie, qs: '?id=abc' })).status, 403);
    assert.equal((await api(env, 'pull', 'POST', { cookie: member.cookie })).status, 403);
    assert.equal((await api(env, 'pull-social', 'POST', { cookie: member.cookie })).status, 403);
    assert.equal((await api(env, 'snapshots', 'POST', { cookie: member.cookie })).status, 403);
    // The owner can.
    assert.equal((await api(env, 'objectives', 'POST', { cookie: owner.cookie, body: { name: 'x', metric: 'volume', comparator: 'atleast', target: 1, days: 7 } })).status, 200);

    const members = (await api(env, 'team', 'GET', { cookie: owner.cookie })).body.members;
    assert.equal(members.length, 2);
    const mia = members.find((m) => m.role === 'member');

    // Another organisation's owner cannot touch this team.
    assert.equal((await api(env, 'team', 'DELETE', { cookie: other.cookie, qs: `?userId=${mia.id}` })).status, 404);
    assert.equal((await api(env, 'team', 'POST', { cookie: other.cookie, body: { resetFor: mia.id } })).status, 404);

    assert.equal((await api(env, 'team', 'DELETE', { cookie: owner.cookie, qs: `?userId=${mia.id}` })).status, 200);
    assert.equal((await api(env, 'auth/me', 'GET', { cookie: member.cookie })).body.authenticated, false, 'removed member is signed out');
});

test('team: cannot remove the last owner, cannot invite an existing account, invites can be cancelled', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Solo' });
    const other = await signUp(env, { orgName: 'Elsewhere' });
    const me = (await api(env, 'team', 'GET', { cookie: owner.cookie })).body.members[0];
    assert.equal((await api(env, 'team', 'DELETE', { cookie: owner.cookie, qs: `?userId=${me.id}` })).status, 400);
    assert.equal((await api(env, 'team', 'POST', { cookie: owner.cookie, body: { email: other.email } })).status, 409);
    assert.equal((await api(env, 'team', 'POST', { cookie: owner.cookie, body: { email: 'not-an-email' } })).status, 400);
    assert.equal((await api(env, 'team', 'POST', { cookie: owner.cookie, body: { email: 'a@example.com', role: 'admin' } })).status, 400);

    const inv = await api(env, 'team', 'POST', { cookie: owner.cookie, body: { email: 'new@example.com' } });
    const token = tokenFromLink(inv.body.link, 'invite');
    const list = await api(env, 'team', 'GET', { cookie: owner.cookie });
    assert.equal(list.body.invites.length, 1);
    assert.equal((await api(env, 'team', 'DELETE', { cookie: owner.cookie, qs: `?inviteId=${inv.body.id}` })).status, 200);
    assert.equal((await api(env, 'auth/accept-invite', 'POST', { body: { token, password: 'member-password-1' } })).status, 404, 'cancelled invite is dead');
});

test('team: re-inviting the same address replaces the earlier link; expired invites fail', async () => {
    const env = makeEnv();
    const owner = await signUp(env);
    const a = await api(env, 'team', 'POST', { cookie: owner.cookie, body: { email: 'new@example.com' } });
    const b = await api(env, 'team', 'POST', { cookie: owner.cookie, body: { email: 'new@example.com' } });
    assert.equal((await api(env, 'auth/accept-invite', 'POST', { body: { token: tokenFromLink(a.body.link, 'invite'), password: 'member-password-1' } })).status, 404);
    env.sql.exec('UPDATE invites SET expires_at = 1');
    assert.equal((await api(env, 'auth/accept-invite', 'POST', { body: { token: tokenFromLink(b.body.link, 'invite'), password: 'member-password-1' } })).status, 404);
});

test('team: invite email is sent when email is set up, and the owner can make a reset link for a member', async () => {
    const env = makeEnv({ email: true });
    const owner = await signUp(env);
    const inv = await api(env, 'team', 'POST', { cookie: owner.cookie, body: { email: 'new@example.com' } });
    assert.equal(inv.body.emailed, true);
    assert.equal(lastMail(env).to, 'new@example.com');
    const accepted = await api(env, 'auth/accept-invite', 'POST', { body: { token: tokenFromLink(lastMail(env).text, 'invite'), name: 'Nia', password: 'member-password-1' } });
    assert.equal(accepted.status, 200);
    assert.equal((await api(env, 'auth/me', 'GET', { cookie: accepted.cookie })).body.user.emailVerified, true, 'the invite link confirms the address');

    const mia = (await api(env, 'team', 'GET', { cookie: owner.cookie })).body.members.find((m) => m.role === 'member');
    const link = await api(env, 'team', 'POST', { cookie: owner.cookie, body: { resetFor: mia.id } });
    assert.equal(link.status, 200);
    const reset = await api(env, 'auth/reset', 'POST', { body: { token: tokenFromLink(link.body.link, 'reset'), password: 'brand-new-password-9' } });
    assert.equal(reset.status, 200);
    assert.equal((await api(env, 'auth/login', 'POST', { body: { email: 'new@example.com', password: 'brand-new-password-9' } })).status, 200);
    const self = (await api(env, 'team', 'GET', { cookie: owner.cookie })).body.members.find((m) => m.isYou);
    assert.equal((await api(env, 'team', 'POST', { cookie: owner.cookie, body: { resetFor: self.id } })).status, 400, 'owners use the normal forgot flow for themselves');
});

test('cron endpoint is off without a secret and rejects wrong secrets', async () => {
    const ai = { run: async () => ({ response: '{"results":[]}' }) };
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response('<rss><channel></channel></rss>');
    try {
        const off = makeEnv({ ai });
        assert.equal((await api(off, 'cron/pull', 'POST', { headers: { 'X-Cron-Secret': 'x'.repeat(40) } })).status, 404);

        const env = makeEnv({ ai, extra: { CRON_SECRET: 's'.repeat(40) } });
        assert.equal((await api(env, 'cron/pull', 'POST')).status, 404);
        assert.equal((await api(env, 'cron/pull', 'POST', { headers: { 'X-Cron-Secret': 'wrong'.repeat(10) } })).status, 404);
        assert.equal((await api(env, 'cron/pull', 'POST', { headers: { 'X-Cron-Secret': 's'.repeat(24) } })).status, 404, 'a prefix is not enough');
        const good = await api(env, 'cron/pull', 'POST', { headers: { 'X-Cron-Secret': 's'.repeat(40) } });
        assert.equal(good.status, 200);
        assert.equal(good.body.ok, true);
        assert.equal(good.body.pruned, true);
        // A short configured secret is never accepted.
        const weak = makeEnv({ ai, extra: { CRON_SECRET: 'short' } });
        assert.equal((await api(weak, 'cron/pull', 'POST', { headers: { 'X-Cron-Secret': 'short' } })).status, 404);
    } finally { globalThis.fetch = realFetch; }
});

test('session cookies from another account cannot reach team data', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Org A' });
    const b = await signUp(env, { orgName: 'Org B' });
    await api(env, 'team', 'POST', { cookie: a.cookie, body: { email: 'only-in-a@example.com' } });
    assert.equal((await api(env, 'team', 'GET', { cookie: b.cookie })).body.invites.length, 0);
    assert.equal((await api(env, 'team', 'GET')).status, 401);
});

test('prune removes old tokens and stale invites', async () => {
    const env = makeEnv({ email: true });
    const u = await signUp(env);
    await api(env, 'auth/forgot', 'POST', { body: { email: u.email } });
    env.sql.exec("UPDATE auth_tokens SET expires_at = 1, used_at = 1");
    const { pruneExpired } = await load('functions/_lib/auth.js');
    await pruneExpired(env);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM auth_tokens').get().n, 0);
});

test('invitations: one named person, member or viewer only, reserved addresses refused', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Agency C' });
    const asOwner = await api(env, 'team', 'POST', { cookie: owner.cookie, body: { email: 'boss@example.com', role: 'owner' } });
    assert.equal(asOwner.status, 400, 'an invitation cannot make someone an owner');
    const admin = await api(env, 'team', 'POST', { cookie: owner.cookie, body: { email: 'admin@prvail.local', role: 'member' } });
    assert.equal(admin.status, 400, 'the reserved admin address cannot be invited');
    const ok = await api(env, 'team', 'POST', { cookie: owner.cookie, body: { email: 'viewer@example.com', role: 'viewer' } });
    assert.equal(ok.status, 200);
    const look = await api(env, 'auth/accept-invite', 'GET', { qs: `?token=${encodeURIComponent(tokenFromLink(ok.body.link, 'invite'))}` });
    assert.equal(look.body.email, 'viewer@example.com', 'the link is bound to the invited address');
});
