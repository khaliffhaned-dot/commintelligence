import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';
import { cleanRule, evaluateSpike, runSpikes } from '../functions/_lib/spike.js';
import { newKey, bearerKey } from '../functions/_lib/apikeys.js';

const NOW = () => Math.floor(Date.now() / 1000);
const DAY = 86400;
function addClient(env, org, name = 'Petronas') {
    const id = crypto.randomUUID();
    env.sql.prepare('INSERT INTO clients (id, org_id, name, industry, created_at, updated_at) VALUES (?,?,?,?,?,?)').run(id, org.id, name, 'Energy', NOW(), NOW());
    return id;
}
function addItems(env, title, n, secondsAgo) {
    for (let i = 0; i < n; i++) env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, classified) VALUES (?,?,?,?,?,?,0)').run(crypto.randomUUID(), title + ' ' + i, 'https://x.my/' + crypto.randomUUID(), 'x.my', NOW() - secondsAgo, NOW());
}

test('spike rule: fires only past its minimum and its multiple of the usual, and not during its cooldown', () => {
    const rule = { windowHours: 6, multiplier: 3, minCount: 5, cooldownHours: 6 };
    const now = 1_800_000_000;
    assert.equal(evaluateSpike(rule, { count: 4, prior: 0, now }).fire, false, 'under the minimum');
    assert.equal(evaluateSpike(rule, { count: 5, prior: 0, now }).fire, true, 'a quiet client: the usual is floored at 1');
    assert.equal(evaluateSpike(rule, { count: 12, prior: 280, now }).fire, false, '12 in a window where the usual is 10');
    assert.equal(evaluateSpike(rule, { count: 40, prior: 280, now }).fire, true);
    assert.equal(evaluateSpike(rule, { count: 40, prior: 280, lastFiredAt: now - 3600, now }).fire, false, 'cooling down');
    assert.equal(evaluateSpike(rule, { count: 40, prior: 280, lastFiredAt: now - 3600, now }).wouldFire, true);
    assert.ok(cleanRule({ windowHours: 0 }).error && cleanRule({}).rule.windowHours === 6);
});

test('spike rules: an owner adds one, a dry run changes nothing, the cron check fires it once, and another organisation sees none of it', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Alpha' }), other = await signUp(env, { orgName: 'Beta' });
    const clientId = addClient(env, owner.org);
    addItems(env, 'Petronas profit', 8, 3600);
    const dry = await api(env, 'spike-rules', 'POST', { cookie: owner.cookie, qs: '?dry=1', body: { clientId, minCount: 5 } });
    assert.equal(dry.status, 200); assert.equal(dry.body.now.wouldFire, true); assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM spike_rules').get().n, 0, 'the dry run saved nothing');
    assert.equal((await api(env, 'spike-rules', 'POST', { cookie: other.cookie, body: { clientId } })).status, 404, 'not their client');
    const made = await api(env, 'spike-rules', 'POST', { cookie: owner.cookie, body: { clientId, name: 'Petronas surge', minCount: 5 } });
    assert.equal(made.status, 200);
    assert.deepEqual(await runSpikes(env, NOW()), { checked: 1, fired: 1 });
    assert.deepEqual(await runSpikes(env, NOW() + 60), { checked: 1, fired: 0 }, 'cooldown');
    const list = await api(env, 'spike-rules', 'GET', { cookie: owner.cookie });
    assert.equal(list.body.rules.length, 1); assert.equal(list.body.events.length, 1); assert.equal(list.body.events[0].ruleSnapshot.name, 'Petronas surge');
    assert.equal((await api(env, 'spike-rules', 'GET', { cookie: other.cookie })).body.events.length, 0);
    assert.equal((await api(env, 'spike-rules', 'PATCH', { cookie: owner.cookie, qs: '?event=' + list.body.events[0].id, body: { note: '' } })).status, 400, 'a note is required');
    assert.equal((await api(env, 'spike-rules', 'PATCH', { cookie: owner.cookie, qs: '?event=' + list.body.events[0].id, body: { note: 'Called the editor.' } })).status, 200);
    assert.equal((await api(env, 'spike-rules', 'PATCH', { cookie: other.cookie, qs: '?id=' + made.body.id, body: { active: false } })).status, 404, 'another organisation cannot touch it');
});

test('API keys: shown once, hashed at rest, read a short list of routes as a viewer, cannot write, revoke at once', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Alpha' }), other = await signUp(env, { orgName: 'Beta' });
    assert.equal((await api(env, 'keys', 'POST', { cookie: other.cookie, body: {} })).status, 400, 'a name is required');
    const k = await api(env, 'keys', 'POST', { cookie: owner.cookie, body: { name: 'Looker Studio' } });
    assert.equal(k.status, 200); assert.match(k.body.key, /^prv_[0-9a-f]{40}$/); assert.equal(bearerKey(new Request('https://x', { headers: { Authorization: 'Bearer ' + k.body.key } })), k.body.key);
    const row = env.sql.prepare('SELECT * FROM api_keys').get();
    assert.notEqual(row.key_hash, k.body.key); assert.equal(row.prefix, k.body.key.slice(0, 10));
    const bearer = { headers: { Authorization: 'Bearer ' + k.body.key } };
    assert.equal((await api(env, 'sectors', 'GET', bearer)).status, 200, 'reads coverage');
    assert.equal((await api(env, 'team', 'GET', bearer)).status, 403, 'not members');
    assert.equal((await api(env, 'audit', 'GET', bearer)).status, 403, 'not the audit log');
    assert.equal((await api(env, 'keys', 'GET', bearer)).status, 403, 'not other keys');
    assert.equal((await api(env, 'notes', 'POST', { ...bearer, body: {} })).status, 403, 'never writes');
    assert.equal((await api(env, 'sectors', 'GET', { headers: { Authorization: 'Bearer prv_' + '0'.repeat(40) } })).status, 401);
    assert.equal((await api(env, 'keys', 'GET', { cookie: other.cookie })).body.keys.length, 0, 'another organisation does not see it');
    assert.ok(env.sql.prepare('SELECT last_used_at FROM api_keys').get().last_used_at, 'last use is recorded');
    assert.equal((await api(env, 'keys', 'DELETE', { cookie: owner.cookie, qs: '?id=' + k.body.id })).status, 200);
    assert.equal((await api(env, 'sectors', 'GET', bearer)).status, 401, 'a revoked key stops at once');
    assert.equal(newKey().length, 44);
});

test('evidence log: entries are added to a claim check of the same organisation, never edited, and a file needs its hash', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Alpha' }), other = await signUp(env, { orgName: 'Beta' });
    const cid = crypto.randomUUID();
    env.sql.prepare('INSERT INTO claim_checks (id, org_id, user_id, created_by, claim, verdict, evidence_json, spread_json, supporting_json, contradicting_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(cid, owner.org.id, 'u', 'a@b.c', 'A claim', 'Unverified', '[]', '{}', '[]', '[]', NOW());
    const add = (cookie, b) => api(env, 'evidence', 'POST', { cookie, body: { subjectKind: 'claim', subjectId: cid, ...b } });
    assert.equal((await add(other.cookie, { kind: 'note', text: 'x' })).status, 404, 'not their case');
    assert.equal((await add(owner.cookie, { kind: 'note' })).status, 400, 'nothing to record');
    assert.equal((await add(owner.cookie, { kind: 'file', filename: 'a.png' })).status, 400, 'a file needs its hash');
    assert.equal((await add(owner.cookie, { kind: 'note', text: 'Called the outlet; they deny it.' })).status, 200);
    assert.equal((await add(owner.cookie, { kind: 'file', filename: 'a.png', sha256: 'a'.repeat(64) })).status, 200);
    const list = await api(env, 'evidence', 'GET', { cookie: owner.cookie, qs: '?kind=claim&id=' + cid });
    assert.equal(list.body.entries.length, 2); assert.equal(list.body.entries[1].sha256, 'a'.repeat(64));
    assert.throws(() => env.sql.prepare("UPDATE evidence_entries SET text = 'changed'").run(), /cannot be edited/);
    assert.equal((await api(env, 'evidence', 'GET', { cookie: other.cookie, qs: '?kind=claim&id=' + cid })).status, 404);
});

test('the screens for these features exist: evidence log under a check, API key and spike cards in Settings tabs', async () => {
    const fs = await import('node:fs');
    const w = fs.readFileSync(new URL('../workspace-ui.ts', import.meta.url), 'utf8');
    assert.match(w, /function evidenceLog[(]/); assert.ok(w.includes("q('#team-keys')") && w.includes("q('#team-spikes')"));
    assert.ok(!/innerHTML/.test(w), 'built with DOM calls only');
    const s = fs.readFileSync(new URL('../settings-cards.ts', import.meta.url), 'utf8');
    assert.ok(s.includes('Copy this key now') && s.includes('Test on the past week') && !/innerHTML/.test(s));
    assert.match(fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8'), /data-claim-id=/);
});
