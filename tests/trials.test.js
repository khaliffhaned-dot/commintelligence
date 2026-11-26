import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, tokenFromLink } from './helpers.js';

const NOW = () => Math.floor(Date.now() / 1000);
const DAY = 86400;
const PASS = 'correct-horse-battery';

async function setup(extra = {}) {
    const env = makeEnv({ extra: { ADMIN_PASSCODE: PASS, ...extra } });
    const admin = await api(env, 'auth/admin', 'POST', { body: { passcode: PASS } });
    assert.equal(admin.status, 200);
    return { env, admin: admin.cookie };
}
const trialToken = (link) => new URL(link).searchParams.get('trial');
const trialSignup = (env, link, over = {}) => api(env, 'auth/signup', 'POST', {
    body: { email: `t${Math.random().toString(36).slice(2, 8)}@example.com`, password: 'a-long-password-1', name: 'Tia', orgName: 'Trial Agency', acceptTerms: true, trial: trialToken(link), ...over } });
const create = async (env, admin, body = {}) => (await api(env, 'trials', 'POST', { cookie: admin, body })).body;

test('trials: only the site admin manages them', async () => {
    const { env, admin } = await setup();
    const owner = await signUp(env, { orgName: 'Ordinary Agency' });
    for (const [m, extra] of [['GET', {}], ['POST', { body: { count: 1 } }], ['PATCH', { qs: '?orgId=x', body: { activate: true } }], ['DELETE', { qs: '?inviteId=x' }]]) {
        assert.equal((await api(env, 'trials', m, { cookie: owner.cookie, ...extra })).status, 403, m + ' as an ordinary owner');
        assert.equal((await api(env, 'trials', m, { ...extra })).status, 401, m + ' signed out');
    }
    assert.equal((await api(env, 'trials', 'GET', { cookie: admin })).status, 200);
});

test('trials: a link made without a length gives a full week (the waitlist button relies on this)', async () => {
    const { env, admin } = await setup({ SIGNUP_CODE: 'closed-signup-code' });
    assert.equal((await api(env, 'trials', 'GET', { cookie: admin })).body.defaultDays, 7);
    const made = await create(env, admin, { count: 1, label: 'someone@agency.my' });
    assert.equal(made.days, 7);
    const r = await trialSignup(env, made.links[0].link);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(Math.abs(r.body.org.trialEndsAt - (NOW() + 7 * DAY)) < 10, 'ends seven days after the account is created');
});

test('trials: create ten links, each makes one trial account that ends after the chosen days', async () => {
    const { env, admin } = await setup({ SIGNUP_CODE: 'closed-signup-code' }); // sign-up is otherwise by invite code only
    const made = await create(env, admin, { count: 10, days: 3, label: 'Beta' });
    assert.equal(made.links.length, 10);
    assert.equal(new Set(made.links.map((l) => l.link)).size, 10, 'every link is different');
    assert.deepEqual(made.links.slice(0, 2).map((l) => l.label), ['Beta 1', 'Beta 2']);
    assert.ok(!JSON.stringify(env.sql.prepare('SELECT * FROM trial_invites').all()).includes(trialToken(made.links[0].link)), 'only a hash of the token is stored');

    // without a link or code, sign-up is still closed
    assert.equal((await api(env, 'auth/signup', 'POST', { body: { email: 'x@example.com', password: 'a-long-password-1', name: 'X', orgName: 'Nope Agency' } })).status, 403);

    const r = await trialSignup(env, made.links[0].link);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.role, 'owner');
    assert.ok(Math.abs(r.body.org.trialEndsAt - (NOW() + 3 * DAY)) < 10, 'ends three days after the account is created');

    const me = (await api(env, 'auth/me', 'GET', { cookie: r.cookie })).body;
    assert.equal(me.org.trialEndsAt, r.body.org.trialEndsAt);
    assert.equal((await api(env, 'clients', 'GET', { cookie: r.cookie })).status, 200, 'the trial account works');

    // a link works once
    assert.equal((await trialSignup(env, made.links[0].link)).status, 403, 'used link');
    assert.equal((await trialSignup(env, 'https://x/?trial=bogus')).status, 403, 'garbage token');
    // the other nine still work, and each gets its own organisation
    const rest = await Promise.all(made.links.slice(1).map((l) => trialSignup(env, l.link, { orgName: 'Agency ' + l.label })));
    assert.ok(rest.every((x) => x.status === 200), rest.map((x) => x.status).join());
    assert.equal(env.sql.prepare('SELECT COUNT(*) n FROM orgs WHERE trial_ends_at IS NOT NULL').get().n, 10);
    assert.equal(new Set(rest.map((x) => x.body.org.id)).size, 9);

    const list = (await api(env, 'trials', 'GET', { cookie: admin })).body.trials;
    assert.equal(list.length, 10);
    assert.ok(list.every((t) => t.status === 'active' && t.ownerEmail && t.endsAt));
    const logs = (await api(env, 'audit', 'GET', { cookie: r.cookie }));
    assert.equal(logs.status, 200, 'a trial owner reads their own log');
    assert.ok(logs.body.entries.some((e) => e.action === 'trial.started'));
    assert.ok(env.sql.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'trial.created'").get().n >= 1);
});

test('trials: expired, cancelled and limited links; validation and caps', async () => {
    const { env, admin } = await setup();
    const [a, b, c] = (await create(env, admin, { count: 3 })).links;
    const list = () => api(env, 'trials', 'GET', { cookie: admin }).then((r) => r.body.trials);
    const ids = (await list()).map((t) => t.id);

    assert.equal((await api(env, 'trials', 'DELETE', { cookie: admin, qs: '?inviteId=' + ids[0] })).status, 200);
    assert.equal((await api(env, 'trials', 'DELETE', { cookie: admin, qs: '?inviteId=' + ids[0] })).status, 404, 'already cancelled');
    const cancelled = (await list()).find((t) => t.id === ids[0]);
    assert.equal(cancelled.status, 'cancelled');
    let refused = 0;
    for (const l of [a, b, c]) { if ((await trialSignup(env, l.link, { orgName: 'Try ' + l.label })).status === 403) refused++; }
    assert.equal(refused, 1, 'exactly the cancelled link is refused');

    env.sql.prepare('UPDATE trial_invites SET expires_at = ? WHERE used_at IS NULL').run(NOW() - 10);
    assert.equal((await trialSignup(env, (await create(env, admin, { count: 1 })).links[0].link)).status, 200, 'a fresh link works');
    const old = env.sql.prepare('SELECT COUNT(*) n FROM trial_invites WHERE expires_at < ?').get(NOW()).n;
    assert.ok(old >= 1);
    assert.ok((await list()).some((t) => t.status === 'link expired' || t.status === 'cancelled'));

    // validation and caps
    const post = (body) => api(env, 'trials', 'POST', { cookie: admin, body });
    assert.equal((await post({ count: 21 })).status, 400);
    assert.equal((await post({ count: 0 })).status, 400);
    assert.equal((await post({ days: 0 })).status, 400);
    assert.equal((await post({ days: 31 })).status, 400);
    assert.equal((await post({ count: 20 })).status, 200);
    assert.equal((await post({ count: 20 })).status, 200);
    assert.equal((await post({ count: 20 })).status, 409, 'no more than 50 unused links at once');
});

test('trials: while active a trial cannot spend shared quotas; when it ends the account stops working; extend and activate', async () => {
    const { env, admin } = await setup();
    const { links } = await create(env, admin, { count: 1, days: 3 });
    const t = await trialSignup(env, links[0].link);
    const orgId = t.body.org.id;
    const asTrial = (route, method, extra = {}) => api(env, route, method, { cookie: t.cookie, ...extra });

    for (const [route, body] of [['pull', undefined], ['pull-social', undefined], ['backfill', { clientId: 'x', action: 'tag' }]]) {
        const r = await asTrial(route, 'POST', { body });
        assert.equal(r.status, 403, route);
        assert.equal(r.body.code, 'trial_limited');
    }
    assert.equal((await asTrial('backfill', 'GET', { qs: '?clientId=x' })).status, 404, 'reading is still allowed (404: no such client)');
    assert.equal((await asTrial('contacts', 'GET')).status, 200);

    // a trial organisation's members share its trial
    const inv = await asTrial('team', 'POST', { body: { email: 'colleague@example.com', role: 'member' } });
    const joined = await api(env, 'auth/accept-invite', 'POST', { body: { token: tokenFromLink(inv.body.link, 'invite'), name: 'Col', password: 'member-password-1' } });
    assert.equal((await api(env, 'contacts', 'GET', { cookie: joined.cookie })).status, 200);

    // the trial ends
    env.sql.prepare('UPDATE orgs SET trial_ends_at = ? WHERE id = ?').run(NOW() - 5, orgId);
    for (const cookie of [t.cookie, joined.cookie]) {
        const r = await api(env, 'contacts', 'GET', { cookie });
        assert.equal(r.status, 403);
        assert.equal(r.body.code, 'trial_ended');
    }
    assert.equal((await api(env, 'auth/me', 'GET', { cookie: t.cookie })).body.authenticated, true, 'they can still see who they are, so the app can explain');
    assert.equal((await api(env, 'auth/login', 'POST', { body: { email: t.body.user.email, password: 'a-long-password-1' } })).status, 200, 'sign-in works; the app then shows the ended notice');
    assert.equal((await api(env, 'trials', 'GET', { cookie: t.cookie })).status, 403);
    assert.equal((await api(env, 'trials', 'GET', { cookie: admin })).body.trials[0].status, 'ended');

    // extend: from now (not from the past end)
    const patch = (body, id = orgId) => api(env, 'trials', 'PATCH', { cookie: admin, qs: '?orgId=' + id, body });
    assert.equal((await patch({})).status, 400);
    assert.equal((await patch({ extendDays: 0 })).status, 400);
    assert.equal((await patch({ extendDays: 91 })).status, 400);
    const ext = await patch({ extendDays: 7 });
    assert.equal(ext.status, 200);
    assert.ok(Math.abs(ext.body.endsAt - (NOW() + 7 * DAY)) < 10, 'extends from today when it had already ended');
    assert.equal((await api(env, 'contacts', 'GET', { cookie: t.cookie })).status, 200, 'works again');

    // turn it into a permanent account
    assert.equal((await patch({ activate: true })).status, 200);
    assert.equal(env.sql.prepare('SELECT trial_ends_at t FROM orgs WHERE id = ?').get(orgId).t, null);
    assert.equal((await asTrial('pull', 'POST')).status, 500, 'no longer limited (it now reaches the pull itself, which needs AI bindings the test lacks)');
    assert.equal((await patch({ extendDays: 3 })).status, 404, 'an activated account is no longer a trial');
    assert.equal((await patch({ extendDays: 3 }, 'no-such-org')).status, 404);
    const acts = (await api(env, 'audit', 'GET', { cookie: admin })).body.entries.map((e) => e.action);
    assert.ok(acts.includes('trial.extended') && acts.includes('trial.activated') && acts.includes('trial.created'));
});

test('trials: links carry a T-PRVAIL-XXXXX-XXXXX-XXXXX code, which also works typed into the invite-code box (any case, spaces) once', async () => {
    const { newTrialCode, normalizeTrialCode } = await import('../functions/api/trials.js');
    const codes = Array.from({ length: 200 }, () => newTrialCode());
    for (const c of codes) assert.match(c, /^T-PRVAIL-[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}$/, 'no 0, O, 1 or I');
    assert.equal(new Set(codes).size, codes.length, 'every code is different');
    assert.equal(normalizeTrialCode('t prvail 7kq2m x9d4r hb3vn'), 'T-PRVAIL-7KQ2M-X9D4R-HB3VN');
    assert.equal(normalizeTrialCode('abc-def'), 'abc-def', 'other tokens pass through');

    const { env, admin } = await setup({ SIGNUP_CODE: 'closed-signup-code' });
    const made = await create(env, admin, { count: 1, label: 'LinkedIn' });
    const code = trialToken(made.links[0].link);
    assert.match(code, /^T-PRVAIL-/);
    const typed = code.toLowerCase().replace(/-/g, ' ');
    const r = await api(env, 'auth/signup', 'POST', { body: { email: 'typed@example.com', password: 'a-long-password-1', name: 'T', orgName: 'Typed Agency', acceptTerms: true, code: typed } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.org.trialEndsAt, 'a trial account');
    const again = await trialSignup(env, made.links[0].link);
    assert.equal(again.status, 403, 'used once only');
});
