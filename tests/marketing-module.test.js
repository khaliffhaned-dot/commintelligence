import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
import { api, makeEnv, signUp, site } from './helpers.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const app = read('../index.tsx');
const modulesSrc = read('../modules.ts');
const M = await import('data:text/javascript;base64,' + Buffer.from(transformSync(modulesSrc, { loader: 'ts', format: 'esm' }).code).toString('base64'));

test('Marketing is a labelled sidebar entry with its own screen, in the Marketing module', () => {
    assert.match(app, /data-view="marketing-view">Marketing<\/a>/);
    assert.match(app, /<div id="marketing-view" class="view view-hidden"><\/div>/);
    assert.match(app, /'marketing-view': \(\) => renderMarketingView\(\)/, 'the React Marketing screen is the route');
    const m = M.moduleOf('marketing-view');
    assert.ok(m, 'marketing is in a module');
    assert.equal(m.name, 'Marketing');
    assert.equal(m.tabs[0].view, 'marketing-view', 'marketing leads the module');
    assert.deepEqual(m.tabs.map((t) => t.view), ['marketing-view', 'workspace-workflow-view', 'team-members-view']);
    assert.equal(M.moduleOf('workspace-workflow-view').name, 'Marketing', 'tasks open under the same module');
});

test('the React Marketing screen carries the board-3 states and API wiring', () => {
    const screen = read('../src/screens/Marketing.tsx');
    assert.match(screen, /Loading campaigns/, 'loading state');
    assert.match(screen, /No campaigns yet/, 'empty state');
    assert.match(screen, /No campaigns match/, 'no-results state');
    assert.match(screen, /We could not load your campaigns/, 'error state');
    assert.match(screen, /Try again/, 'error retry');
    assert.match(screen, /role === 'viewer'/, 'viewer role is read-only');
    assert.match(screen, /Your role is read-only/, 'read-only note');
    assert.match(screen, /\/api\/campaigns/, 'same campaign API');
    assert.match(screen, /\/api\/campaign-report-shares/, 'same report-share API');
    assert.match(screen, /format=csv/, 'CSV download uses the same filtered query');
    assert.match(screen, /validateCampaign/, 'form validation is reused');
    assert.match(screen, /Client report links/, 'owner link list');
    assert.match(screen, /role === 'owner'/, 'owner-only links');
});

test('the Marketing screen reuses the workflow card (same APIs) and carries the read-only state', () => {
    const start = app.indexOf('async function renderWorkflowView(');
    const view = app.slice(start, app.indexOf('function renderEngagePrepView()', start));
    assert.match(view, /containerId === 'marketing-view' \? 'Marketing'/, 'the screen names itself');
    assert.match(view, /const readOnly = authState\.role === 'viewer'/, 'viewer role is read');
    assert.match(view, /Your role is read-only\. You can read campaigns here/, 'a clear note for viewers');
    assert.match(view, /\/api\/campaigns\?id=/, 'same campaign API');
    assert.match(view, /stateError\('load campaigns', e\)/, 'campaign errors retry through the API');
    assert.match(view, /No campaigns yet/, 'empty state');
    assert.match(view, /No campaigns match/, 'no-results state');
});

test('campaigns persist through the API: create, read, update, status change, delete', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Agency Co' });
    const client = await api(env, 'clients', 'POST', { cookie: owner.cookie, body: site('Maybank') });
    assert.equal(client.status, 200, JSON.stringify(client.body));
    const cid = client.body.data?.id || client.body.id;

    const created = await api(env, 'campaigns', 'POST', {
        cookie: owner.cookie,
        body: { name: 'Raya Push 2027', clientId: cid, goal: 'Savings sign-ups', channels: 'Social, radio', budgetSen: 500000, impressions: 120000, clicks: 2400, conversions: 120, status: 'planning', startsOn: '2027-03-01', endsOn: '2027-04-15' },
    });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    assert.ok(created.body.id);

    const list = await api(env, 'campaigns', 'GET', { cookie: owner.cookie });
    assert.equal(list.status, 200);
    const c = list.body.campaigns.find((x) => x.id === created.body.id);
    assert.ok(c, 'the created campaign is listed');
    assert.equal(c.name, 'Raya Push 2027');
    assert.equal(c.clientName, 'Maybank');
    assert.equal(c.budgetSen, 500000);
    assert.equal(c.impressions, 120000);
    assert.equal(c.clicks, 2400);
    assert.equal(c.conversions, 120);
    assert.equal(c.startsOn, '2027-03-01');
    assert.equal(c.endsOn, '2027-04-15');

    // A record in the database, not only in the answer.
    const row = env.sql.prepare('SELECT name, client_id, goal, budget_sen FROM campaigns WHERE id = ?').get(created.body.id);
    assert.equal(row.name, 'Raya Push 2027');
    assert.equal(row.client_id, cid);
    assert.equal(row.budget_sen, 500000);

    const patched = await api(env, 'campaigns', 'PATCH', { cookie: owner.cookie, qs: '?id=' + created.body.id, body: { status: 'active', goal: 'Savings sign-ups, revised' } });
    assert.equal(patched.status, 200, JSON.stringify(patched.body));
    const after = await api(env, 'campaigns', 'GET', { cookie: owner.cookie, qs: '?status=active' });
    assert.equal(after.body.campaigns.length, 1);
    assert.equal(after.body.campaigns[0].goal, 'Savings sign-ups, revised');

    const del = await api(env, 'campaigns', 'DELETE', { cookie: owner.cookie, qs: '?id=' + created.body.id });
    assert.equal(del.status, 200, JSON.stringify(del.body));
    const gone = await api(env, 'campaigns', 'GET', { cookie: owner.cookie });
    assert.equal(gone.body.campaigns.length, 0);
});

test('validation and tenancy: bad numbers, unknown client, another organisation', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Agency One' });
    const other = await signUp(env, { orgName: 'Agency Two' });

    assert.equal((await api(env, 'campaigns', 'POST', { cookie: owner.cookie, body: { name: 'Bad rates', impressions: 10, clicks: 20 } })).status, 400);
    assert.equal((await api(env, 'campaigns', 'POST', { cookie: owner.cookie, body: { name: 'Bad budget', budgetSen: -1 } })).status, 400);
    assert.equal((await api(env, 'campaigns', 'POST', { cookie: owner.cookie, body: { name: 'Bad dates', startsOn: '2027-04-01', endsOn: '2027-03-01' } })).status, 400);
    assert.equal((await api(env, 'campaigns', 'POST', { cookie: owner.cookie, body: { name: 'No client', clientId: 'nonexistent' } })).status, 404);
    assert.equal((await api(env, 'campaigns', 'POST', { cookie: owner.cookie, body: { name: '', } })).status, 400);

    const made = await api(env, 'campaigns', 'POST', { cookie: owner.cookie, body: { name: 'Mine only' } });
    assert.equal(made.status, 200);
    const theirs = await api(env, 'campaigns', 'GET', { cookie: other.cookie });
    assert.equal(theirs.body.campaigns.length, 0, 'another organisation sees none');
    const patchTheirs = await api(env, 'campaigns', 'PATCH', { cookie: other.cookie, qs: '?id=' + made.body.id, body: { status: 'closed' } });
    assert.equal(patchTheirs.status, 404, 'another organisation cannot change it');
});

test('a viewer can read campaigns but every write is refused by the middleware', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Agency Three' });
    // Invite a viewer and accept, so the session really carries the viewer role.
    const invite = await api(env, 'team', 'POST', { cookie: owner.cookie, body: { email: 'viewer@example.com', role: 'viewer' } });
    assert.equal(invite.status, 200, JSON.stringify(invite.body));
    const raw = invite.body.data?.link || invite.body.link || '';
    const token = decodeURIComponent((String(raw).match(/[?&]invite=([^&\s]+)/) || [])[1] || '');
    assert.ok(token, 'invite link carries a token');
    const joined = await api(env, 'auth/accept-invite', 'POST', { body: { token, name: 'Viewer', password: 'a-long-password-9' } });
    assert.equal(joined.status, 200, JSON.stringify(joined.body));
    const viewerCookie = joined.cookie;
    assert.ok(viewerCookie, 'viewer has a session');

    const made = await api(env, 'campaigns', 'POST', { cookie: owner.cookie, body: { name: 'Visible to all' } });
    assert.equal(made.status, 200);

    const read = await api(env, 'campaigns', 'GET', { cookie: viewerCookie });
    assert.equal(read.status, 200, JSON.stringify(read.body));
    assert.equal(read.body.campaigns.length, 1, 'viewer can read');

    const post = await api(env, 'campaigns', 'POST', { cookie: viewerCookie, body: { name: 'Nope' } });
    assert.equal(post.status, 403);
    assert.match(post.body.error, /read-only/);
    const patch = await api(env, 'campaigns', 'PATCH', { cookie: viewerCookie, qs: '?id=' + made.body.id, body: { status: 'closed' } });
    assert.equal(patch.status, 403);
    const del = await api(env, 'campaigns', 'DELETE', { cookie: viewerCookie, qs: '?id=' + made.body.id });
    assert.equal(del.status, 403);

    // Unauthenticated has no session at all.
    const anon = await api(env, 'campaigns', 'GET', {});
    assert.equal(anon.status, 401);
});
