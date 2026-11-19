import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';

const NOW = () => Math.floor(Date.now() / 1000);
const business = (env, id) => env.sql.prepare("UPDATE orgs SET plan = 'business' WHERE id = ?").run(id);

function cloud(env, reply) {
    env.AI = { run: async (m) => (/bge|embedding/i.test(m) ? { data: [Array(1024).fill(0.1)] } : { response: JSON.stringify(reply) }) };
    const ids = env.sql.prepare('SELECT id FROM items').all().map((r) => r.id);
    env.VECTORIZE = { query: async () => ({ matches: ids.map((id) => ({ id, score: 0.9 })) }) };
}
const article = (env, id, title) => env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at) VALUES (?,?,?,?,?,?)').run(id, title, 'https://n.example.com/' + id, 'FMT', NOW() - 3600, NOW());
const reply = { verdict: 'Contradicted', confidence: 'Medium', reasoning: 'Headlines say deposits are safe.', supporting: [], contradicting: [0], risk: 'High', riskReason: 'Bank run.' };
const run = (env, cookie, claim = 'Bank Negara has frozen all savings accounts') => api(env, 'claim', 'POST', { cookie, body: { claim } });

async function setup() {
    const env = makeEnv();
    env.REPORTS = { store: new Map(), put: async function (k, v, o) { this.store.set(k, { v, o }); } };
    const a = await signUp(env, { orgName: 'Alpha Comms' });
    const b = await signUp(env, { orgName: 'Beta Comms' });
    business(env, a.org.id); business(env, b.org.id);
    article(env, 'a1', 'Bank Negara: savings accounts are safe');
    cloud(env, reply);
    return { env, a, b };
}

test('claim history: every check is saved with its evidence, model, hash and an immutable snapshot', async () => {
    const { env, a } = await setup();
    const r = await run(env, a.cookie);
    assert.equal(r.status, 200);
    assert.ok(r.body.id, 'the answer carries the saved id');
    const row = env.sql.prepare('SELECT * FROM claim_checks WHERE id = ?').get(r.body.id);
    assert.equal(row.org_id, a.org.id);
    assert.equal(row.verdict, 'Contradicted');
    assert.equal(row.review_status, 'pending');
    assert.equal(row.prompt_version, 'claim-v1');
    assert.match(row.content_hash, /^[0-9a-f]{64}$/);
    const snap = env.REPORTS.store.get(row.snapshot_key);
    assert.ok(snap && snap.v.includes('Bank Negara'), 'the snapshot is in R2');
    assert.equal(snap.o.customMetadata.sha256, row.content_hash, 'the hash matches the stored snapshot record');
});

test('claim history: list and detail are scoped to the organisation', async () => {
    const { env, a, b } = await setup();
    const r = await run(env, a.cookie);
    assert.equal((await api(env, 'claim-history', 'GET', {})).status, 401);
    const mine = (await api(env, 'claim-history', 'GET', { cookie: a.cookie })).body.items;
    assert.equal(mine.length, 1);
    assert.equal((await api(env, 'claim-history', 'GET', { cookie: b.cookie })).body.items.length, 0, 'another organisation sees nothing');
    assert.equal((await api(env, 'claim-history', 'GET', { cookie: b.cookie, qs: '?id=' + r.body.id })).status, 404);
    const detail = (await api(env, 'claim-history', 'GET', { cookie: a.cookie, qs: '?id=' + r.body.id })).body;
    assert.equal(detail.claim, 'Bank Negara has frozen all savings accounts');
    assert.equal(detail.evidence.length, 1);
    assert.deepEqual(detail.contradicting, [0]);
    assert.equal(detail.review.status, 'pending');
});

test('claim history: a person can confirm or override; the system verdict is never edited; reviews are audited and org-scoped', async () => {
    const { env, a, b } = await setup();
    const id = (await run(env, a.cookie)).body.id;
    const patch = (cookie, body) => api(env, 'claim-history', 'PATCH', { cookie, qs: '?id=' + id, body });

    assert.equal((await patch(b.cookie, { status: 'confirmed' })).status, 404, 'another organisation cannot review it');
    assert.equal((await patch(a.cookie, { status: 'maybe' })).status, 400);
    assert.equal((await patch(a.cookie, { status: 'overridden', finalVerdict: 'Supported' })).status, 400, 'an override needs a reason');
    assert.equal((await patch(a.cookie, { status: 'overridden', finalVerdict: 'Contradicted', note: 'same' })).status, 400, 'cannot override with the same verdict');
    assert.equal((await patch(a.cookie, { status: 'overridden', finalVerdict: 'Bogus', note: 'x' })).status, 400);

    assert.equal((await patch(a.cookie, { status: 'overridden', finalVerdict: 'Mixed', note: 'BNM statement is partly about term deposits' })).status, 200);
    const row = env.sql.prepare('SELECT * FROM claim_checks WHERE id = ?').get(id);
    assert.equal(row.verdict, 'Contradicted', 'the original system verdict is untouched');
    assert.equal(row.final_verdict, 'Mixed');
    assert.equal(row.review_status, 'overridden');
    assert.equal(row.reviewed_by, a.email);
    assert.ok(env.sql.prepare("SELECT 1 FROM audit_log WHERE action = 'claim.review' AND org_id = ?").get(a.org.id), 'the review is in the audit log');

    assert.equal((await patch(a.cookie, { status: 'confirmed' })).status, 200);
    const list = (await api(env, 'claim-history', 'GET', { cookie: a.cookie })).body.items[0];
    assert.equal(list.reviewStatus, 'confirmed');
    assert.equal(list.finalVerdict, 'Contradicted', 'confirming sets the final verdict back to the system one');
});

test('claim history: no evidence is still saved as Unverified; a failed verdict step is not saved', async () => {
    const { env, a } = await setup();
    env.VECTORIZE = { query: async () => ({ matches: [] }) };
    const none = await run(env, a.cookie, 'A claim with nothing stored about it');
    assert.equal(none.body.verdict, 'Unverified');
    assert.ok(none.body.id);
    env.sql.prepare('DELETE FROM claim_checks').run();
    env.VECTORIZE = { query: async () => ({ matches: [{ id: 'a1', score: 0.9 }] }) };
    env.AI = { run: async (m) => { if (/bge|embedding/i.test(m)) return { data: [Array(1024).fill(0.1)] }; throw new Error('down'); } };
    const failed = await run(env, a.cookie);
    assert.equal(failed.body.verdict, null);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM claim_checks').get().n, 0);
});

test('claim history: if saving fails the person still gets the result', async () => {
    const { env, a } = await setup();
    env.sql.exec('DROP TABLE claim_checks');
    const r = await run(env, a.cookie);
    assert.equal(r.status, 200);
    assert.equal(r.body.verdict, 'Contradicted');
    assert.equal(r.body.id ?? null, null);
});
