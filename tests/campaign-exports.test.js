import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { api, makeEnv, signUp, site, load } from './helpers.js';

function fakeR2() {
    const store = new Map();
    return {
        store,
        put: async (k, v) => { store.set(k, v); },
        get: async (k) => (store.has(k) ? { body: store.get(k) } : null),
        list: async ({ prefix }) => ({ objects: [...store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key, uploaded: new Date(), size: 1 })), truncated: false }),
    };
}

const openReport = async (env, url) => {
    const mod = await load('functions/r/[token].js');
    const token = url.split('/r/')[1];
    const res = await mod.onRequestGet({ request: new Request(url), env, params: { token } });
    return { status: res.status, html: await res.text(), headers: res.headers };
};

async function seedCampaign(env, owner, { name = 'Raya Push', clientName = 'Maybank', restricted = false } = {}) {
    const c = await api(env, 'clients', 'POST', { cookie: owner.cookie, body: site(clientName) });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    const clientId = c.body.data?.id || c.body.id;
    if (restricted) env.sql.prepare('UPDATE clients SET restricted = 1 WHERE id = ?').run(clientId);
    const made = await api(env, 'campaigns', 'POST', {
        cookie: owner.cookie,
        body: {
            name, clientId, goal: 'Raise <savings> sign-ups', channels: 'Social, radio', budgetSen: 500000,
            impressions: 120000, clicks: 2400, conversions: 120, status: 'active', startsOn: '2027-03-01', endsOn: '2027-04-15',
            description: 'Spring push',
        },
    });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    return { clientId, campaignId: made.body.id };
}

test('campaign CSV: same fields as the app, filtered, audited, formula-safe', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'CSV Agency' });
    await seedCampaign(env, owner);
    await api(env, 'campaigns', 'POST', { cookie: owner.cookie, body: { name: '=SUM(1+1) trick', status: 'planning' } });

    const mw = await load('functions/api/_middleware.js');
    const h = (await load('functions/api/campaigns.js')).onRequestGet;
    const run = async (qs) => {
        const data = {};
        const cookie = owner.cookie;
        const res = await mw.onRequest({
            request: new Request('https://app.example.com/api/campaigns' + qs, { method: 'GET', headers: { 'CF-Connecting-IP': '10.9.9.9', 'X-Requested-With': 'fetch', Cookie: cookie } }),
            env, data, next: () => h({ request: new Request('https://app.example.com/api/campaigns' + qs), env, data }),
        });
        const raw = Buffer.from(await res.arrayBuffer()); return { status: res.status, text: raw.toString('utf8'), head: raw.subarray(0, 3).toString('hex'), headers: res.headers };
    };

    const all = await run('?format=csv');
    assert.equal(all.status, 200);
    assert.match(all.headers.get('Content-Type'), /text\/csv/);
    assert.match(all.headers.get('Content-Disposition'), /^attachment; filename="campaigns-\d{4}-\d{2}-\d{2}\.csv"$/);
    assert.equal(all.head, 'efbbbf', 'BOM first (EF BB BF), like the clients file');
    const lines = all.text.replace(/^﻿/, '').trim().split('\r\n');
    assert.equal(lines[0], 'name,client,status,goal,channels,budget_ringgit,starts_on,ends_on,people_reached,clicks,conversions,open_tasks,approvals_waiting,description');
    assert.equal(lines.length, 3, 'header plus two campaigns');
    assert.match(lines[1], /^Raya Push,Maybank,active,Raise <savings> sign-ups,"Social, radio",5000,2027-03-01,2027-04-15,120000,2400,120,0,0,Spring push$/);
    assert.match(lines[2], /^'=SUM\(1\+1\) trick,/, 'a leading = is neutralised, not run as a formula');
    const audit = env.sql.prepare("SELECT * FROM audit_log WHERE action = 'campaign.export'").all();
    assert.equal(audit.length, 1, 'the download is audited once');
    assert.match(audit[0].detail, /2 campaigns/);

    const filtered = await run('?format=csv&status=planning');
    assert.equal(filtered.text.replace(/^﻿/, '').trim().split('\r\n').length, 2, 'the status filter applies to the file too');
    const searched = await run('?format=csv&q=Maybank');
    assert.match(searched.text, /Raya Push/);
    assert.doesNotMatch(searched.text, /SUM\(1\+1\)/, 'the search filter applies too');

    const plain = await run('');
    assert.equal(plain.status, 200);
    assert.match(JSON.parse(plain.text).campaigns[0].name, /Raya Push/);
});

test('campaign report link: owner makes a frozen client page; print view works; revoke and delete stop it', async () => {
    const REPORTS = fakeR2();
    const env = makeEnv({ extra: { REPORTS } });
    const owner = await signUp(env, { orgName: 'Report Agency' });
    const { campaignId } = await seedCampaign(env, owner);

    const task = await api(env, 'tasks', 'POST', { cookie: owner.cookie, body: { title: 'Draft landing page', campaignId, status: 'todo' } });
    assert.equal(task.status, 200, JSON.stringify(task.body));
    const done = await api(env, 'tasks', 'PATCH', { cookie: owner.cookie, qs: '?id=' + task.body.id, body: { status: 'done' } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const member = env.sql.prepare('SELECT user_id FROM memberships WHERE org_id = ? AND user_id <> ? LIMIT 1').get(owner.org.id, owner.res?.user?.id || '');
    const approverId = member ? member.user_id : owner.org.id; // fallback never used: signup creates the owner's membership

    const approval = await api(env, 'approvals', 'POST', { cookie: owner.cookie, body: { title: 'Press release v1', campaignId, approverIds: [approverId] } });
    assert.equal(approval.status, 200, JSON.stringify(approval.body));

    const made = await api(env, 'campaign-report-shares', 'POST', { cookie: owner.cookie, body: { campaignId, title: 'Raya Push report', days: 14 } });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    assert.match(made.body.url, /\/r\/[A-Za-z0-9_-]{20,}$/);

    const page = await openReport(env, made.body.url);
    assert.equal(page.status, 200);
    assert.match(page.html, /<h1>Raya Push report<\/h1>/);
    assert.match(page.html, /Raise &lt;savings&gt; sign-ups/, 'goal shown and escaped');
    assert.match(page.html, /RM 5,000/, 'budget in ringgit');
    assert.match(page.html, /1 March 2027/);
    assert.match(page.html, /120,000/);
    assert.match(page.html, /2%/);
    assert.match(page.html, /Draft landing page/);
    assert.match(page.html, />Done</, 'completed task listed');
    assert.match(page.html, /Press release v1/);
    assert.match(page.html, /Waiting/, 'pending approval listed');
    assert.match(page.html, /matches the fingerprint/);
    assert.match(page.html, /window\.print\(\)/, 'print / save-as-PDF button');
    assert.match(page.html, /@media print/, 'print styles');
    assert.match(page.headers.get('X-Robots-Tag'), /noindex/);
    assert.equal((await api(env, 'campaign-report-shares', 'GET', { cookie: owner.cookie })).body.shares.length, 1);
    assert.equal((await api(env, 'campaign-report-shares', 'GET', { cookie: owner.cookie })).body.shares[0].views, 1);

    // The copy is frozen: a later edit does not change the client page.
    await api(env, 'campaigns', 'PATCH', { cookie: owner.cookie, qs: '?id=' + campaignId, body: { goal: 'Changed later', impressions: 999 } });
    assert.match((await openReport(env, made.body.url)).html, /Raise &lt;savings&gt; sign-ups/);
    assert.doesNotMatch((await openReport(env, made.body.url)).html, /Changed later/);

    // Deleting a campaign revokes its report links.
    assert.equal((await api(env, 'campaigns', 'DELETE', { cookie: owner.cookie, qs: '?id=' + campaignId })).status, 200);
    assert.equal((await openReport(env, made.body.url)).status, 404, 'deleted campaign: the client page stops');
});

test('campaign report links: owner only, own organisation only, revoke works, viewer cannot write', async () => {
    const REPORTS = fakeR2();
    const env = makeEnv({ extra: { REPORTS } });
    const a = await signUp(env, { orgName: 'Alpha' });
    const b = await signUp(env, { orgName: 'Beta' });
    const { campaignId } = await seedCampaign(env, a);

    assert.equal((await api(env, 'campaign-report-shares', 'POST', { cookie: b.cookie, body: { campaignId } })).status, 404, 'another organisation cannot share it');
    assert.equal((await api(env, 'campaign-report-shares', 'GET', { cookie: b.cookie })).body.shares.length, 0);
    assert.equal((await api(env, 'campaign-report-shares', 'POST', { cookie: a.cookie, body: { campaignId: 'nope' } })).status, 404);

    const made = await api(env, 'campaign-report-shares', 'POST', { cookie: a.cookie, body: { campaignId } });
    assert.equal(made.status, 200);
    assert.equal((await api(env, 'campaign-report-shares', 'DELETE', { cookie: b.cookie, qs: '?id=' + made.body.id })).status, 404, 'another organisation cannot revoke it');
    assert.equal((await api(env, 'campaign-report-shares', 'DELETE', { cookie: a.cookie, qs: '?id=' + made.body.id })).status, 200);
    assert.equal((await openReport(env, made.body.url)).status, 404, 'revoked link stops');

    // A viewer reads campaigns and the CSV, but cannot make a link.
    const invite = await api(env, 'team', 'POST', { cookie: a.cookie, body: { email: 'viewer2@example.com', role: 'viewer' } });
    assert.equal(invite.status, 200, JSON.stringify(invite.body));
    const raw = invite.body.data?.link || invite.body.link || '';
    const token = decodeURIComponent((String(raw).match(/[?&]invite=([^&\s]+)/) || [])[1] || '');
    const joined = await api(env, 'auth/accept-invite', 'POST', { body: { token, name: 'Viewer', password: 'a-long-password-9' } });
    assert.equal(joined.status, 200, JSON.stringify(joined.body));
    assert.equal((await api(env, 'campaign-report-shares', 'POST', { cookie: joined.cookie, body: { campaignId } })).status, 403, 'viewer cannot make a client link');
    assert.equal((await api(env, 'campaign-report-shares', 'GET', { cookie: joined.cookie })).status, 403, 'viewer cannot list links');
});

test('existing snapshot report links still work beside campaign links', async () => {
    const REPORTS = fakeR2();
    const env = makeEnv({ extra: { REPORTS } });
    const owner = await signUp(env, { orgName: 'Both Agency' });
    const key = `${owner.org.id}/2026-11-20T02-00-00-000Z.json`;
    await REPORTS.put(key, JSON.stringify({ savedAt: '2026-11-20T02:00:00.000Z', organisation: 'Both Agency', report: { days: 30, scope: { type: 'organisation' }, outputs: { articles: 7, sources: 2, bySource: [] }, outcomes: { sentimentMix: {}, netSentiment: 3 }, impact: { objectives: [], met: 0, total: 0 }, outreach: { sent: 1, coverageRate: 50 } } }));
    assert.equal((await api(env, 'snapshots', 'PATCH', { cookie: owner.cookie, qs: '?key=' + encodeURIComponent(key) })).status, 200);
    const snap = await api(env, 'report-shares', 'POST', { cookie: owner.cookie, body: { key, title: 'Snapshot report' } });
    assert.equal(snap.status, 200, JSON.stringify(snap.body));
    const page = await openReport(env, snap.body.url);
    assert.equal(page.status, 200);
    assert.match(page.html, /Snapshot report/);
    assert.doesNotMatch(page.html, /Print \/ save as PDF/, 'the snapshot page is unchanged');

    const { campaignId } = await seedCampaign(env, owner);
    const camp = await api(env, 'campaign-report-shares', 'POST', { cookie: owner.cookie, body: { campaignId } });
    assert.equal(camp.status, 200, JSON.stringify(camp.body));
    assert.match((await openReport(env, camp.body.url)).html, /Print \/ save as PDF/, 'the campaign page has its print button');
});

test('the Marketing screen wires the CSV download and the owner-only client report', () => {
    const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const start = app.indexOf('async function renderWorkflowView(');
    const view = app.slice(start, app.indexOf('function renderEngagePrepView()', start));
    assert.match(view, /id="wf-camp-csv"/, 'download button in the card');
    assert.match(view, /\/api\/campaigns\?' \+ qs\.toString\(\)/, 'download uses the filtered list');
    assert.match(view, /data-mk-report=/, 'client report button on each row');
    assert.match(view, /authState\.role === 'owner' \? `<button[^`]*data-mk-report/, 'only owners see it');
    assert.match(view, /\/api\/campaign-report-shares', 'POST'/, 'the link is made through the API');
});

test('campaign report links: the owner can list a link again, copy it, and revoke it; once revoked the page is gone', async () => {
    const REPORTS = fakeR2();
    const env = makeEnv({ extra: { REPORTS, MFA_ENCRYPTION_KEY: 'k'.repeat(40) } });
    const owner = await signUp(env, { orgName: 'List Agency' });
    const other = await signUp(env, { orgName: 'Other Agency' });
    const { campaignId } = await seedCampaign(env, owner, { name: 'Raya Push' });

    const made = await api(env, 'campaign-report-shares', 'POST', { cookie: owner.cookie, body: { campaignId, title: 'Raya Push report' } });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const mineId = made.body.id;
    const link = made.body.url;

    // Opened once before listing, so the row shows an open count and a last-opened date.
    assert.equal((await openReport(env, link)).status, 200);

    const listed = await api(env, 'campaign-report-shares', 'GET', { cookie: owner.cookie });
    assert.equal(listed.status, 200, JSON.stringify(listed.body));
    assert.equal(listed.body.shares.length, 1);
    const row = listed.body.shares[0];
    assert.equal(row.id, mineId);
    assert.equal(row.campaign, 'Raya Push', 'the list names the campaign');
    assert.equal(row.title, 'Raya Push report');
    assert.equal(row.live, true);
    assert.equal(row.canCopy, true, 'a copy of the link is kept, so the owner can read it again');
    assert.equal(row.url, link, 'the link read back is the link that was made');
    assert.equal(row.revokedAt, null);
    assert.equal(row.views, 1);
    assert.ok(row.lastViewedAt, 'last opened is recorded');
    assert.ok(row.createdAt && row.expiresAt > row.createdAt);

    // Another organisation sees nothing, and cannot revoke.
    const theirs = await api(env, 'campaign-report-shares', 'GET', { cookie: other.cookie });
    assert.equal(theirs.body.shares.length, 0, 'another organisation lists none of these');
    assert.equal((await api(env, 'campaign-report-shares', 'DELETE', { cookie: other.cookie, qs: '?id=' + mineId })).status, 404);
    assert.equal((await openReport(env, link)).status, 200, 'a failed revoke leaves the link live');

    // Revoke as the owner. The row stays listed, now revoked, and hands back no link.
    const gone = await api(env, 'campaign-report-shares', 'DELETE', { cookie: owner.cookie, qs: '?id=' + mineId });
    assert.equal(gone.status, 200, JSON.stringify(gone.body));
    const after = (await api(env, 'campaign-report-shares', 'GET', { cookie: owner.cookie })).body.shares[0];
    assert.equal(after.live, false);
    assert.ok(after.revokedAt, 'state is revoked');
    assert.equal(after.canCopy, false);
    assert.equal(after.url, null, 'a revoked link is never handed back');
    assert.equal((await api(env, 'campaign-report-shares', 'DELETE', { cookie: owner.cookie, qs: '?id=' + mineId })).status, 404, 'revoking twice finds nothing live');
    assert.equal((await openReport(env, link)).status, 404, 'the revoked public page no longer serves the report');
});

test('campaign report links made before a readable copy was kept: listed and revocable, but not copyable', async () => {
    const REPORTS = fakeR2();
    const env = makeEnv({ extra: { REPORTS } }); // no encryption key: the link stays shown-once, as it was
    const owner = await signUp(env, { orgName: 'Old Agency' });
    const { campaignId } = await seedCampaign(env, owner);
    const made = await api(env, 'campaign-report-shares', 'POST', { cookie: owner.cookie, body: { campaignId } });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const row = (await api(env, 'campaign-report-shares', 'GET', { cookie: owner.cookie })).body.shares[0];
    assert.equal(row.live, true);
    assert.equal(row.canCopy, false, 'no saved copy, so nothing to read back');
    assert.equal(row.url, null);
    assert.equal((await openReport(env, made.body.url)).status, 200, 'the shown-once link still works');
    assert.equal((await api(env, 'campaign-report-shares', 'DELETE', { cookie: owner.cookie, qs: '?id=' + made.body.id })).status, 200);
    assert.equal((await openReport(env, made.body.url)).status, 404);
});
