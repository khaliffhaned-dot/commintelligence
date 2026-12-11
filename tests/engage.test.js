import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const engage = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../engage.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));
const { attentionItems, boardColumns, nextStatus, funnel, suggestContacts, pitchEmail, followUpEmail, defaultFollowup, daysBetween, STATUSES } = engage;
const tsx = read('../index.tsx'), css = read('../index.css');

const DAY = 86400, NOW = 1_800_000_000;
const p = (o) => ({ id: 'p' + Math.random(), subject: 'S', status: 'Drafted', createdAt: NOW - DAY, sentAt: null, followupAt: null, coverageUrl: null, ...o });

test('attention: due follow-ups first (most overdue first), then replies with no article after a week, then drafts left unsent; the rest is left alone', () => {
    const list = [
        p({ id: 'draft', status: 'Drafted', createdAt: NOW - 5 * DAY }),
        p({ id: 'new-draft', status: 'Drafted', createdAt: NOW - 1 * DAY }),
        p({ id: 'late', status: 'Sent', sentAt: NOW - 9 * DAY, followupAt: NOW - 4 * DAY }),
        p({ id: 'today', status: 'Sent', sentAt: NOW - 3 * DAY, followupAt: NOW - 100 }),
        p({ id: 'future', status: 'Sent', sentAt: NOW - DAY, followupAt: NOW + 2 * DAY }),
        p({ id: 'waiting', status: 'Replied', sentAt: NOW - 8 * DAY }),
        p({ id: 'fresh-reply', status: 'Replied', sentAt: NOW - 2 * DAY }),
        p({ id: 'linked', status: 'Replied', sentAt: NOW - 20 * DAY, coverageUrl: 'https://n.my/a' }),
        p({ id: 'done', status: 'Covered', sentAt: NOW - 30 * DAY, coverageUrl: 'https://n.my/b' }),
    ];
    const out = attentionItems(list, NOW);
    assert.deepEqual(out.map((a) => a.pitch.id), ['late', 'today', 'waiting', 'draft']);
    assert.deepEqual(out.map((a) => a.kind), ['followup', 'followup', 'awaiting-link', 'stale-draft']);
    assert.equal(out[0].label, 'Follow-up 4 days overdue');
    assert.equal(out[1].label, 'Follow-up due today');
    assert.equal(attentionItems(list, NOW, 2).length, 2, 'it can be capped');
});

test('board: every status has a column, cards count days from when they were sent (drafted for drafts), and due follow-ups come first in Sent', () => {
    const cols = boardColumns([
        p({ id: 'a', status: 'Sent', sentAt: NOW - 2 * DAY, followupAt: NOW + DAY }),
        p({ id: 'b', status: 'Sent', sentAt: NOW - 6 * DAY, followupAt: NOW - DAY }),
        p({ id: 'c', status: 'Drafted', createdAt: NOW - 4 * DAY }),
        p({ id: 'x', status: 'Mystery' }),
    ], NOW);
    assert.deepEqual(Object.keys(cols), STATUSES);
    assert.deepEqual(cols.Sent.map((c) => [c.pitch.id, c.due, c.daysIn]), [['b', true, 6], ['a', false, 2]]);
    assert.equal(cols.Drafted[0].daysIn, 4);
    assert.equal(Object.values(cols).flat().length, 3, 'an unknown status is not drawn');
});

test('next status: draft to sent to replied to covered, and nothing after; declined stays put', () => {
    assert.deepEqual(['Drafted', 'Sent', 'Replied', 'Covered', 'Declined'].map(nextStatus), ['Sent', 'Replied', 'Covered', null, null]);
});

test('funnel: rates are of the pitches that went out, and an empty board shows no rate rather than 0%', () => {
    assert.deepEqual(funnel({ Drafted: 2, Sent: 3, Replied: 2, Covered: 1, Declined: 2 }), { drafted: 2, sent: 8, replied: 3, covered: 1, repliedRate: 37.5, coveredRate: 12.5 });
    const empty = funnel({});
    assert.equal(empty.repliedRate, null);
    assert.equal(empty.coveredRate, null);
});

test('who to pitch: the same beat by meaning, a record of coverage, and a nudge away from anyone pitched in the last week; no beat match means no suggestion', () => {
    const contacts = [
        { id: 'fin', name: 'Aisha', outlet: 'The Edge', beat: 'Banking & Finance', pitches: 4, covered: 3 },
        { id: 'fin2', name: 'Ben', outlet: 'Biz Daily', beat: 'Finance', pitches: 2, covered: 0 },
        { id: 'prop', name: 'Chong', outlet: 'Star', beat: 'Property', pitches: 5, covered: 5 },
        { id: 'none', name: 'Dewi', outlet: 'Radio', beat: '', pitches: 9, covered: 9 },
        { id: 'recent', name: 'Eli', outlet: 'The Sun', beat: 'Banking', pitches: 1, covered: 1, lastPitchedAt: NOW - 2 * DAY },
    ];
    const out = suggestContacts('Bank launches new SME financing for first-time founders', contacts, NOW, 5);
    assert.deepEqual(out.map((s) => s.contact.id), ['fin', 'fin2', 'recent'], 'finance by meaning; property and a contact with no beat are never suggested');
    assert.match(out[0].reasons.join(' '), /covers Banking & Finance/);
    assert.match(out[0].reasons.join(' '), /3 of 4 pitched got coverage/);
    assert.match(out[2].reasons.join(' '), /pitched in the last week/);
    assert.deepEqual(suggestContacts('', contacts, NOW), []);
    assert.equal(suggestContacts('Bank news', contacts, NOW, 1).length, 1, 'limit is honoured');
});

test('email drafts: fixed templates with the contact\'s first name and [brackets] to fill in; no AI is involved', () => {
    const a = pitchEmail({ subject: 'SME financing report', contactName: 'Aisha Rahman', clientName: 'Acme Bank' });
    assert.match(a, /^Subject: SME financing report\n\nHi Aisha,/);
    assert.match(a, /on behalf of Acme Bank/);
    assert.match(a, /\[the news hook\]/);
    assert.match(pitchEmail({ subject: 'X' }), /Hi there,/);
    const b = followUpEmail({ subject: 'SME financing report', contactName: 'Aisha Rahman', sentAt: Date.UTC(2026, 10, 12) / 1000 });
    assert.match(b, /^Subject: Following up: SME financing report/);
    assert.match(b, /my note on 12 November about "SME financing report"/);
    assert.match(followUpEmail({ subject: 'X' }), /my note about "X"/);
});

test('dates: a default follow-up is three days on, as YYYY-MM-DD, and days between never go negative', () => {
    assert.equal(defaultFollowup(Date.UTC(2026, 10, 20) / 1000), '2026-11-23');
    assert.equal(defaultFollowup(Date.UTC(2026, 10, 20) / 1000, 7), '2026-11-27');
    assert.equal(daysBetween(NOW, NOW - 10), 0);
    assert.equal(daysBetween(NOW - 2 * DAY - 5, NOW), 2);
});

test('the pitch board: wired into the app (board, list, attention list, funnel, drag and drop, move menu, copy email, who to pitch) and the nav says Pitch Board', () => {
    assert.match(tsx, /from '\.\/engage';/);
    assert.match(tsx, /data-view="outreach-pitches-view">Pitch Board<\/a>/);
    for (const t of [/<h2>Pitch Board<\/h2>/, /Needs attention today/, /Where pitches get to/, /draggable="true" data-card=/, /data-drop="\$\{st\}"/, /aria-label="Move this pitch to"/, /Copy follow-up email|Follow-up email/, /Who to pitch:/, /data-pview="board"/, /data-pscope="client"/, /navigator\.clipboard\.writeText/]) assert.match(tsx, t);
    assert.match(tsx, /if \(to === 'Sent' && !p\.followupAt\) payload\.followupDate = engageDefaultFollowup/, 'sending a pitch sets a follow-up date unless one is set');
    assert.match(tsx, /if \(to === 'Covered'\) \{ pitchLinkingId = id;/, 'Covered is only reached by linking an article');
    assert.match(css, /\.pboard \{ display: grid; grid-template-columns: repeat\(5,/);
    assert.match(css, /\.pcol__body\.is-over/);
    assert.doesNotMatch(read('../engage.ts'), /fetch\(|AI\.run|askModels/, 'the rules call no network and no model');
});

test('campaign plan: whatever the model returns is cleaned to text, trimmed and capped; angles are de-duplicated; no usable name or message means no plan', () => {
    const { cleanPlan, campaignRollup, campaignKey, MAX_ANGLES } = engage;
    assert.equal(cleanPlan(null), null);
    assert.equal(cleanPlan({ campaignName: 'X' }), null, 'no key message');
    assert.equal(cleanPlan({ keyMessage: 'M' }), null, 'no name');
    const plan = cleanPlan({
        campaignName: '  Hijau   Launch ', keyMessage: 'Sustainable, made here.',
        timeline: [{ phase: 'Teaser', duration: 'Week 1-2', description: '<img src=x onerror=alert(1)>' }, null, 'junk', { phase: '', description: '' }],
        pitchAngles: ['Local brand cuts plastic by half', 'local brand cuts plastic by half', '  ', 7, 'Founders on going green', 'a', 'b', 'c', 'd'],
    });
    assert.equal(plan.campaignName, 'Hijau Launch');
    assert.equal(plan.timeline.length, 1, 'bad timeline rows are dropped');
    assert.equal(plan.timeline[0].description, '<img src=x onerror=alert(1)>', 'kept as text: the page escapes it when it draws it');
    assert.deepEqual(plan.angles.slice(0, 3), ['Local brand cuts plastic by half', '7', 'Founders on going green']);
    assert.ok(plan.angles.length <= MAX_ANGLES);
    assert.deepEqual(cleanPlan({ campaignName: 'N', keyMessage: 'Only the message' }).angles, ['Only the message'], 'no angles: the key message is the one angle');
    assert.equal(cleanPlan({ campaignName: 'N', keyMessage: 'M', timeline: 'nope' }).timeline.length, 0);

    const roll = campaignRollup([
        p({ campaign: 'Hijau Launch', status: 'Drafted' }), p({ campaign: 'hijau launch ', status: 'Sent', sentAt: NOW - DAY, followupAt: NOW - 10 }),
        p({ campaign: 'Hijau Launch', status: 'Covered', sentAt: NOW - 3 * DAY, coverageUrl: 'https://n.my/a' }), p({ campaign: 'Hijau Launch', status: 'Declined', sentAt: NOW - DAY }),
        p({ campaign: 'Raya', status: 'Drafted' }), p({ campaign: '', status: 'Sent' }), p({ status: 'Sent' }),
    ], NOW);
    assert.deepEqual(roll.map((r) => [r.name, r.total]), [['Hijau Launch', 4], ['Raya', 1]], 'case and spacing do not split a campaign; pitches with no campaign are left out');
    assert.deepEqual([roll[0].sent, roll[0].covered, roll[0].coveredRate, roll[0].due], [3, 1, 33.3, 1]);
    assert.equal(roll[1].coveredRate, null);
    assert.equal(campaignKey('  Raya '), 'raya');
});

test('campaign builder to pitch board: the plan asks for pitch angles, is cleaned and escaped before it is drawn, creates drafts one at a time under the campaign, and opens the board filtered to it', () => {
    const builder = tsx.slice(tsx.indexOf('async function handleCampaignBuild()'), tsx.indexOf('/** Renders Due Diligence: Entity Vetting View */'));
    assert.match(builder, /"pitchAngles": An array of 3 to 5 short pitch subject lines/);
    assert.match(builder, /const plan = engageCleanPlan\(await generateJson\(prompt\)\);/);
    assert.doesNotMatch(builder, /\$\{result\.|\$\{item\.(phase|duration|description)\}/, 'nothing from the model goes into the page unescaped');
    for (const t of [/escapeHtml\(plan\.campaignName\)/, /escapeHtml\(plan\.keyMessage\)/, /escapeHtml\(item\.description\)/, /escapeHtml\(a\)/]) assert.match(builder, t);
    assert.match(builder, /Turn this plan into pitches/);
    assert.match(builder, /for \(const subject of chosen\)/, 'one pitch at a time');
    assert.match(builder, /body: JSON\.stringify\(\{ subject, campaign: plan\.campaignName, clientId, status: 'Drafted' \}\)/);
    assert.match(builder, /pitchCampaign = plan\.campaignName; pitchView = 'board'; pitchScope = 'all'; switchView\('outreach-pitches-view'\)/);
    assert.match(tsx, /id="campaign-pitch-link" style="grid-column: 1 \/ -1;"/, 'outside the part that is exported as PDF');
    assert.match(tsx, /campaignRollup as engageCampaigns/);
    assert.match(tsx, /Campaigns<\/h3>/);
    assert.match(tsx, /engageCampaignKey\(p\.campaign\) === engageCampaignKey\(pitchCampaign\)/, 'the board can be limited to one campaign');
    assert.match(tsx, /id="pt-campaign" class="input input-bordered w-full" maxlength="120" value="\$\{escapeHtml\(pitchCampaign \|\| ''\)\}"/, 'new pitches inherit the campaign being viewed');
    assert.match(css, /\.cgrid \{/);
    assert.match(css, /\.cseg--covered \{ background: var\(--success\); \}/);
});
