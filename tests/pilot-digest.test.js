import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, site } from './helpers.js';

const PASS = 'correct-horse-battery';

async function setup() {
    const env = makeEnv({ extra: { ADMIN_PASSCODE: PASS } });
    const admin = await api(env, 'auth/admin', 'POST', { body: { passcode: PASS } });
    assert.equal(admin.status, 200);
    return { env, admin: admin.cookie };
}

test('pilot digest: site admin only, never an ordinary owner', async () => {
    const { env, admin } = await setup();
    const owner = await signUp(env, { orgName: 'Digest Agency' });
    assert.equal((await api(env, 'pilot-digest', 'GET', { cookie: owner.cookie })).status, 403);
    assert.equal((await api(env, 'pilot-digest', 'GET', {})).status, 401);
    assert.equal((await api(env, 'pilot-digest', 'GET', { cookie: admin })).status, 200);
});

test('pilot digest: counts the funnel that already exists, and a client alone is not activation', async () => {
    const { env, admin } = await setup();
    const before = (await api(env, 'pilot-digest', 'GET', { cookie: admin })).body;
    await api(env, 'auth/waitlist', 'POST', { body: { email: 'pilot@example.com', role: 'PR agency', acceptTerms: true } });
    await api(env, 'trials', 'POST', { cookie: admin, body: { count: 1 } });
    const owner = await signUp(env, { orgName: 'Cohort Agency' });
    await api(env, 'clients', 'POST', { cookie: owner.cookie, body: site('www.example.com') });
    await api(env, 'feedback', 'POST', { cookie: owner.cookie, body: { message: 'The weekly report saved me an hour.', rating: 5, screen: 'dashboard-overview-view' } });
    const after = (await api(env, 'pilot-digest', 'GET', { cookie: admin })).body;
    assert.equal(after.waitlist.total, before.waitlist.total + 1);
    assert.equal(after.invites.issued, before.invites.issued + 1);
    assert.equal(after.invites.unused, before.invites.unused + 1);
    assert.equal(after.orgs.total, before.orgs.total + 1);
    assert.equal(after.orgs.withClient, before.orgs.withClient + 1);
    assert.equal(after.orgs.activated, before.orgs.activated, 'activation needs an approved report and a client link, not just a client');
    assert.equal(after.feedback.total, before.feedback.total + 1);
    assert.equal(after.feedback.byScreen[0].screen, 'dashboard-overview-view');
    assert.equal(after.feedback.byScreen[0].meanRating, 5);
    assert.equal(after.windowDays, 7);
});
