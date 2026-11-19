import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';
import { consume, effectivePlan, limitFor, PLANS } from '../functions/_lib/plans.js';

const NOW = () => Math.floor(Date.now() / 1000);
const setPlan = (env, orgId, plan) => env.sql.prepare('UPDATE orgs SET plan = ? WHERE id = ?').run(plan, orgId);

// A stand-in for Workers AI and Vectorize: every query matches the stored articles, and the model answers with `reply`.
function fakeCloud(env, { reply, scores = [0.9, 0.8] } = {}) {
    env.AI = { run: async (model) => (/bge|embedding/i.test(model) ? { data: [Array(1024).fill(0.1)] } : { response: typeof reply === 'string' ? reply : JSON.stringify(reply) }) };
    const ids = env.sql.prepare('SELECT id FROM items ORDER BY id').all().map((r) => r.id);
    env.VECTORIZE = { query: async () => ({ matches: ids.map((id, i) => ({ id, score: scores[i] ?? 0.5 })) }) };
}
function addArticle(env, id, title, source = 'FMT', daysAgo = 1) {
    env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at) VALUES (?,?,?,?,?,?)').run(id, title, 'https://news.example.com/' + id, source, NOW() - daysAgo * 86400, NOW());
}
const claim = (env, cookie, text = 'Bank Negara has frozen all savings accounts') => api(env, 'claim', 'POST', { cookie, body: { claim: text } });

test('plans: new organisations start on Free, existing ones are grandfathered, trials get trial limits', async () => {
    const env = makeEnv();
    env.sql.prepare("INSERT INTO orgs (id, name, created_at) VALUES ('old', 'Old Org', 1)").run();
    env.sql.exec('UPDATE orgs SET plan = \'business\''); // what the migration does for rows that already exist
    const fresh = await signUp(env, { orgName: 'Fresh Agency' });
    assert.equal(env.sql.prepare('SELECT plan FROM orgs WHERE id = ?').get(fresh.org.id).plan, 'free');
    assert.equal(effectivePlan({ plan: 'pro' }), 'pro');
    assert.equal(effectivePlan({ plan: 'pro', trialEndsAt: NOW() + 100 }), 'trial');
    assert.equal(effectivePlan({ plan: 'nonsense' }), 'free');
    assert.equal(limitFor('business', 'claim_check'), Infinity);
});

test('plans: the monthly limit stops further use, per organisation and per metric', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Alpha Agency' });
    const b = await signUp(env, { orgName: 'Beta Agency' });
    const authA = { org: { id: a.org.id, plan: 'free' } };
    const authB = { org: { id: b.org.id, plan: 'free' } };
    const limit = PLANS.free.limits.claim_check;
    for (let i = 1; i <= limit; i++) assert.equal((await consume(env, authA, 'claim_check')).ok, true, 'use ' + i);
    const over = await consume(env, authA, 'claim_check');
    assert.equal(over.ok, false);
    assert.equal(over.used, limit, 'the counter stops at the limit');
    assert.equal((await consume(env, authB, 'claim_check')).ok, true, 'another organisation is unaffected');
    assert.equal((await consume(env, authA, 'detect')).ok, true, 'another metric is unaffected');
});

test('plans: parallel requests cannot overshoot the limit', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Race Agency' });
    const auth = { org: { id: a.org.id, plan: 'free' } };
    const results = await Promise.all(Array.from({ length: PLANS.free.limits.detect + 6 }, () => consume(env, auth, 'detect')));
    assert.equal(results.filter((r) => r.ok).length, PLANS.free.limits.detect);
    assert.equal(env.sql.prepare("SELECT n FROM usage WHERE metric = 'detect'").get().n, PLANS.free.limits.detect);
});

test('plans: /api/plan shows the plan and this month\'s usage; Business is unmetered', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Plan Agency' });
    assert.equal((await api(env, 'plan', 'GET', {})).status, 401, 'signed out');
    await consume(env, { org: { id: a.org.id, plan: 'free' } }, 'claim_check');
    const p = (await api(env, 'plan', 'GET', { cookie: a.cookie })).body;
    assert.equal(p.plan, 'free');
    const m = p.metrics.find((x) => x.metric === 'claim_check');
    assert.deepEqual([m.used, m.limit], [1, PLANS.free.limits.claim_check]);
    setPlan(env, a.org.id, 'business');
    const biz = (await api(env, 'plan', 'GET', { cookie: a.cookie })).body;
    assert.equal(biz.plan, 'business');
    assert.equal(biz.metrics.find((x) => x.metric === 'claim_check').limit, null, 'null means unlimited');
});

test('claim check: no stored coverage means Unverified and the AI is never asked', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Claim Agency' });
    let asked = 0;
    env.AI = { run: async (model) => { if (!/bge|embedding/i.test(model)) asked++; return { data: [Array(1024).fill(0.1)] }; } };
    env.VECTORIZE = { query: async () => ({ matches: [] }) };
    const r = await claim(env, a.cookie);
    assert.equal(r.status, 200);
    assert.equal(r.body.verdict, 'Unverified');
    assert.equal(asked, 0);
});

test('claim check: a firm verdict must cite evidence, otherwise it is downgraded to Unverified', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Cite Agency' });
    addArticle(env, 'a1', 'Bank Negara says savings accounts are safe', 'FMT', 2);
    addArticle(env, 'a2', 'No freeze on deposits, central bank confirms', 'NST', 1);
    fakeCloud(env, { reply: { verdict: 'Contradicted', confidence: 'Medium', reasoning: 'Sounds false.', supporting: [], contradicting: [], risk: 'High', riskReason: 'Bank run.' } });
    const r = await claim(env, a.cookie);
    assert.equal(r.status, 200);
    assert.equal(r.body.verdict, 'Unverified', 'a Contradicted verdict with no cited headline is not trusted');
    assert.equal(r.body.confidence, 'Low');

    fakeCloud(env, { reply: { verdict: 'Contradicted', confidence: 'High', reasoning: 'Headlines say deposits are safe.', supporting: [99], contradicting: [0, 1, 7], risk: 'High', riskReason: 'Could cause a bank run.' } });
    const ok = (await claim(env, a.cookie)).body;
    assert.equal(ok.verdict, 'Contradicted');
    assert.equal(ok.confidence, 'Low', 'High confidence is not allowed on headlines alone');
    assert.deepEqual(ok.contradicting, [0, 1], 'invented headline numbers are dropped');
    assert.deepEqual(ok.supporting, []);
    assert.equal(ok.spread.matches, 2);
    assert.equal(ok.spread.sources.length, 2);
    assert.ok(ok.spread.firstSeen < ok.spread.lastSeen);
});

test('claim check: a bad claim is rejected, a crash still answers in JSON, and the plan limit applies', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Limit Agency' });
    assert.equal((await claim(env, a.cookie, 'short')).status, 400);
    assert.equal((await claim(env, undefined)).status, 401);

    addArticle(env, 'a1', 'Bank Negara says savings accounts are safe');
    env.AI = { run: async (model) => { if (/bge|embedding/i.test(model)) return { data: [Array(1024).fill(0.1)] }; throw new Error('model exploded'); } };
    env.VECTORIZE = { query: async () => ({ matches: [{ id: 'a1', score: 0.9 }] }) };
    const crashed = await claim(env, a.cookie);
    assert.equal(crashed.status, 200, 'the evidence is still returned when the verdict step fails');
    assert.equal(crashed.body.verdict, null);
    assert.equal(crashed.body.evidence.length, 1);
    assert.ok(crashed.body.error);

    // The free plan allows 10 checks a month; bad requests and the crash above counted at most as one each.
    env.sql.prepare("DELETE FROM usage").run();
    fakeCloud(env, { reply: { verdict: 'Unverified', confidence: 'Low', reasoning: 'Not enough.', supporting: [], contradicting: [], risk: 'Low', riskReason: '' } });
    for (let i = 0; i < PLANS.free.limits.claim_check; i++) assert.equal((await claim(env, a.cookie)).status, 200, 'check ' + (i + 1));
    const blocked = await claim(env, a.cookie);
    assert.equal(blocked.status, 402);
    assert.equal(blocked.body.code, 'plan_limit');
    setPlan(env, a.org.id, 'pro');
    assert.equal((await claim(env, a.cookie)).status, 200, 'upgrading lifts the limit immediately');
});
