import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';
import { sha256 } from '../functions/_lib/intel.js';

const NOW = () => Math.floor(Date.now() / 1000);
let n = 0;
async function addMember(env, org, role = 'member') {
    const id = crypto.randomUUID(), token = 'tok-' + id;
    env.sql.prepare('INSERT INTO users (id, email, name, password_hash, salt, created_at, email_verified_at) VALUES (?,?,?,?,?,?,?)').run(id, `wf${++n}-${id.slice(0, 4)}@example.com`, 'Member ' + n, 'ab'.repeat(32), '00'.repeat(16), NOW(), NOW());
    env.sql.prepare('INSERT INTO memberships (user_id, org_id, role) VALUES (?,?,?)').run(id, org.id, role);
    env.sql.prepare('INSERT INTO sessions (token_hash, user_id, org_id, created_at, expires_at, last_used_at) VALUES (?,?,?,?,?,?)').run(await sha256(token), id, org.id, NOW(), NOW() + 99999, NOW());
    return { id, cookie: 'session=' + token };
}
const ownerId = (env, org) => env.sql.prepare("SELECT user_id FROM memberships WHERE org_id = ? AND role = 'owner'").get(org.id).user_id;

test('workflow: a campaign holds tasks; a task can be assigned only to a member, and done sets the completed time', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Alpha' });
    const m = await addMember(env, owner.org);
    const outsider = await signUp(env, { orgName: 'Beta' });
    const c = await api(env, 'campaigns', 'POST', { cookie: owner.cookie, body: { name: 'Raya 2027', startsOn: '2027-03-01', endsOn: '2027-04-15' } });
    assert.equal(c.status, 200);
    assert.equal((await api(env, 'campaigns', 'POST', { cookie: owner.cookie, body: { name: 'Bad', startsOn: '2027-03-02', endsOn: '2027-03-01' } })).status, 400);
    assert.equal((await api(env, 'tasks', 'POST', { cookie: owner.cookie, body: { title: 'Draft release', campaignId: c.body.id, assigneeId: ownerId(env, outsider.org) } })).status, 400, 'outsider cannot be assigned');
    const t = await api(env, 'tasks', 'POST', { cookie: owner.cookie, body: { title: 'Draft release', campaignId: c.body.id, assigneeId: m.id, dueOn: '2027-03-05' } });
    assert.equal(t.status, 200);
    assert.equal((await api(env, 'tasks', 'GET', { cookie: m.cookie, qs: '?mine=1' })).body.tasks.length, 1);
    assert.equal((await api(env, 'tasks', 'PATCH', { cookie: m.cookie, qs: '?id=' + t.body.id, body: { status: 'done' } })).status, 200);
    assert.ok((await api(env, 'tasks', 'GET', { cookie: m.cookie })).body.tasks[0].completedAt);
    assert.equal((await api(env, 'campaigns', 'GET', { cookie: owner.cookie })).body.campaigns[0].openTasks, 0);
    assert.equal((await api(env, 'tasks', 'GET', { cookie: outsider.cookie })).body.tasks.length, 0);
    assert.equal((await api(env, 'tasks', 'PATCH', { cookie: outsider.cookie, qs: '?id=' + t.body.id, body: { title: 'x' } })).status, 404);
    assert.equal((await api(env, 'tasks', 'POST', { cookie: outsider.cookie, body: { title: 'x', campaignId: c.body.id } })).status, 400);
    assert.equal((await api(env, 'campaigns', 'DELETE', { cookie: m.cookie, qs: '?id=' + c.body.id })).status, 403);
    assert.equal((await api(env, 'campaigns', 'DELETE', { cookie: owner.cookie, qs: '?id=' + c.body.id })).status, 200);
    assert.equal((await api(env, 'tasks', 'GET', { cookie: owner.cookie })).body.tasks.length, 0, 'tasks go with the campaign');
});

test('workflow: notes attach to a record in the same organisation only', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Alpha' });
    const other = await signUp(env, { orgName: 'Beta' });
    const c = await api(env, 'campaigns', 'POST', { cookie: owner.cookie, body: { name: 'Launch' } });
    assert.equal((await api(env, 'notes', 'POST', { cookie: owner.cookie, body: { type: 'campaign', id: c.body.id, body: 'Client wants Malay first.' } })).status, 200);
    assert.equal((await api(env, 'notes', 'POST', { cookie: other.cookie, body: { type: 'campaign', id: c.body.id, body: 'x' } })).status, 404);
    assert.equal((await api(env, 'notes', 'GET', { cookie: other.cookie, qs: `?type=campaign&id=${c.body.id}` })).status, 404);
    assert.equal((await api(env, 'notes', 'GET', { cookie: owner.cookie, qs: `?type=campaign&id=${c.body.id}` })).body.notes[0].body, 'Client wants Malay first.');
    assert.equal((await api(env, 'notes', 'POST', { cookie: owner.cookie, body: { type: 'secret', id: c.body.id, body: 'x' } })).status, 404);
});

test('approvals: steps go in order, only the current approver decides, and a refusal needs a comment', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Alpha' });
    const a1 = await addMember(env, owner.org), a2 = await addMember(env, owner.org);
    const r = await api(env, 'approvals', 'POST', { cookie: owner.cookie, body: { title: 'Holding statement v2', approverIds: [a1.id, a2.id] } });
    assert.equal(r.status, 200);
    const patch = (who, body, id = r.body.id) => api(env, 'approvals', 'PATCH', { cookie: who.cookie, qs: '?id=' + id, body });
    assert.equal((await patch(a2, { decision: 'approved' })).status, 403, 'step 2 waits for step 1');
    assert.equal((await patch(owner, { decision: 'approved' })).status, 403, 'not even an owner decides for someone else');
    assert.equal((await patch(a1, { decision: 'approved' })).body.status, 'pending', 'one step left');
    const view = (await api(env, 'approvals', 'GET', { cookie: a2.cookie })).body.approvals[0];
    assert.equal(view.canDecide, true);
    assert.equal(view.awaitingUserId, a2.id);
    assert.equal((await patch(a2, { decision: 'changes_requested' })).status, 400, 'comment required');
    assert.equal((await patch(a2, { decision: 'approved' })).body.status, 'approved');
    assert.equal((await patch(a2, { decision: 'approved' })).status, 409, 'already closed');

    const r2 = await api(env, 'approvals', 'POST', { cookie: owner.cookie, body: { title: 'Q&A', approverIds: [a1.id, a2.id] } });
    assert.equal((await patch(a1, { decision: 'rejected', comment: 'Wrong spokesperson.' }, r2.body.id)).body.status, 'rejected', 'a refusal closes it at once');

    const other = await signUp(env, { orgName: 'Beta' });
    assert.equal((await api(env, 'approvals', 'POST', { cookie: other.cookie, body: { title: 'x', approverIds: [a1.id] } })).status, 400, 'approvers must be in the organisation');
    assert.equal((await api(env, 'approvals', 'GET', { cookie: other.cookie })).body.approvals.length, 0);
});

test('approvals: the requester or an owner can cancel a pending request; a viewer cannot ask', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Alpha' });
    const req = await addMember(env, owner.org), a1 = await addMember(env, owner.org), stranger = await addMember(env, owner.org);
    const viewer = await addMember(env, owner.org, 'viewer');
    assert.equal((await api(env, 'approvals', 'POST', { cookie: viewer.cookie, body: { title: 'x', approverIds: [a1.id] } })).status, 403);
    const r = await api(env, 'approvals', 'POST', { cookie: req.cookie, body: { title: 'Op-ed', approverIds: [a1.id] } });
    assert.equal((await api(env, 'approvals', 'PATCH', { cookie: stranger.cookie, qs: '?id=' + r.body.id, body: { cancel: true } })).status, 403);
    assert.equal((await api(env, 'approvals', 'PATCH', { cookie: req.cookie, qs: '?id=' + r.body.id, body: { cancel: true } })).body.status, 'cancelled');
});

test('AMEC Principle 5: an indicator or objective that uses an AVE name is refused', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Alpha' });
    const bad = await api(env, 'indicators', 'POST', { cookie: owner.cookie, body: { stage: 'impact', name: 'Earned media value (RM)' } });
    assert.equal(bad.status, 400); assert.equal(bad.body.code, 'ave_refused');
    const good = await api(env, 'indicators', 'POST', { cookie: owner.cookie, body: { stage: 'outcome', name: 'Enquiries from press mentions' } });
    assert.equal(good.status, 200);
    assert.equal((await api(env, 'indicators', 'PATCH', { cookie: owner.cookie, qs: '?id=' + good.body.id, body: { name: 'Total AVE' } })).status, 400);
    const obj = await api(env, 'objectives', 'POST', { cookie: owner.cookie, body: { name: 'Reach 1m EMV', metric: 'mentions', comparator: 'atleast', target: 10, days: 30 } });
    assert.equal(obj.status, 400);
});
