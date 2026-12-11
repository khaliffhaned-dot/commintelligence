import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { api, makeEnv, signUp } from './helpers.js';
import {
    campaignStatusLabel, formatBudget, formatCount, campaignRates, formatRate,
    validateCampaign, campaignToDraft, campaignBody,
} from '../marketing-campaigns.ts';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const app = read('../index.tsx');
const apiFile = read('../functions/api/campaigns.js');

const clean = { name: 'Raya 2027', description: '', goal: '', channels: '', clientId: '', status: 'planning', startsOn: '', endsOn: '', budgetRinggit: '', impressions: '', clicks: '', conversions: '' };

test('marketing helpers format money, counts and rates plainly', () => {
    assert.equal(campaignStatusLabel('active'), 'Active');
    assert.equal(campaignStatusLabel(''), 'Planning');
    assert.equal(formatBudget(500000), 'RM 5,000');
    assert.equal(formatBudget(12550), 'RM 125.50');
    assert.equal(formatBudget(null), '');
    assert.equal(formatCount(1200), '1,200');
    assert.deepEqual(campaignRates({ impressions: 1000, clicks: 25, conversions: 5 }), { ctr: 2.5, conv: 20 });
    assert.equal(campaignRates({ impressions: 0, clicks: 0, conversions: 0 }).ctr, null);
    assert.equal(formatRate(2.5), '2.5%');
    assert.equal(formatRate(null), '');
});

test('marketing validation names the field and explains the fix', () => {
    assert.equal(validateCampaign(clean), null);
    assert.equal(validateCampaign({ ...clean, name: '  ' }).field, 'name');
    assert.match(validateCampaign({ ...clean, name: '' }).message, /Type the name/);
    assert.equal(validateCampaign({ ...clean, startsOn: '2027-04-01', endsOn: '2027-03-01' }).field, 'endsOn');
    assert.equal(validateCampaign({ ...clean, budgetRinggit: 'abc' }).field, 'budgetRinggit');
    assert.equal(validateCampaign({ ...clean, impressions: '100', clicks: '150' }).field, 'clicks');
    assert.equal(validateCampaign({ ...clean, clicks: '10', conversions: '20' }).field, 'conversions');
    assert.equal(validateCampaign({ ...clean, impressions: '1,000', clicks: '25' }), null);
});

test('draft conversions round-trip through sen and counts', () => {
    const saved = { name: 'Launch', clientId: 'c1', status: 'active', budgetSen: 250000, impressions: 1000, clicks: 25, conversions: 5, goal: 'Sign-ups', channels: 'Social' };
    const d = campaignToDraft(saved);
    assert.equal(d.budgetRinggit, '2500');
    assert.equal(campaignBody(d).budgetSen, 250000);
    assert.equal(campaignBody(d).impressions, 1000);
    assert.equal(campaignBody(clean).budgetSen, null);
    assert.equal(campaignBody(clean).status, 'planning');
});

test('the screen wires search, lifecycle, view, edit and field-linked errors', () => {
    for (const id of ['wf-camp-q', 'wf-camp-status-filter', 'wf-camp-list', 'wf-camp-form-box', 'wf-camp-new', 'wf-camp-clear']) {
        assert.ok(app.includes(id), id + ' is in the screen');
    }
    assert.match(app, /data-mk-status=/, 'per-campaign status select exists');
    assert.match(app, /data-mk-edit=/, 'edit button exists');
    assert.match(app, /data-mk-view=/, 'view button exists');
    assert.match(app, /fieldError\(fid, msgId, prob\.message\)/, 'validation errors link to fields');
    assert.match(app, /stateError\('load campaigns', e\)/, 'campaign load errors have a retry');
    assert.match(app, /No campaigns match/, 'no-results state is distinct from empty');
    assert.match(app, /No campaigns yet/, 'empty state is distinct from no-results');
    assert.match(app, /import \{ CAMPAIGN_FILTER_STATUSES[^}]*\} from '\.\/marketing-campaigns'/, 'screen imports the marketing rules');
});

test('the API validates the delivery numbers and searches by name, client and text', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Agency' });
    const client = await api(env, 'clients', 'POST', { cookie: owner.cookie, body: { name: 'Maybank', website: 'www.maybank.com', industry: 'Banking & Finance', searchNames: 'Maybank' } });
    assert.equal(client.status, 200, JSON.stringify(client.body));
    const cid = client.body.data?.id || client.body.id;
    const bad = await api(env, 'campaigns', 'POST', { cookie: owner.cookie, body: { name: 'Bad', impressions: 100, clicks: 150 } });
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /Clicks/);
    const neg = await api(env, 'campaigns', 'POST', { cookie: owner.cookie, body: { name: 'Bad', budgetSen: -5 } });
    assert.equal(neg.status, 400);
    const ok = await api(env, 'campaigns', 'POST', { cookie: owner.cookie, body: { name: 'Raya Push', clientId: cid, goal: 'Savings sign-ups', channels: 'Social', budgetSen: 500000, impressions: 1000, clicks: 25, conversions: 5, status: 'planning' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const list = await api(env, 'campaigns', 'GET', { cookie: owner.cookie });
    assert.equal(list.body.campaigns[0].goal, 'Savings sign-ups');
    assert.equal(list.body.campaigns[0].budgetSen, 500000);
    assert.equal(list.body.campaigns[0].clientName, 'Maybank');
    const byQuery = await api(env, 'campaigns', 'GET', { cookie: owner.cookie, qs: '?q=Raya' });
    assert.equal(byQuery.body.campaigns.length, 1);
    const byClient = await api(env, 'campaigns', 'GET', { cookie: owner.cookie, qs: '?clientId=' + cid });
    assert.equal(byClient.body.campaigns.length, 1);
    const none = await api(env, 'campaigns', 'GET', { cookie: owner.cookie, qs: '?q=zzzz' });
    assert.equal(none.body.campaigns.length, 0);
    const patched = await api(env, 'campaigns', 'PATCH', { cookie: owner.cookie, qs: '?id=' + ok.body.id, body: { status: 'active', clicks: 40 } });
    assert.equal(patched.status, 200);
    const after = await api(env, 'campaigns', 'GET', { cookie: owner.cookie });
    assert.equal(after.body.campaigns[0].status, 'active');
    assert.equal(after.body.campaigns[0].clicks, 40);
    assert.match(apiFile, /budget_sen/, 'API stores the budget');
});
