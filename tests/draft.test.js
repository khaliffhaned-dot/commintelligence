import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';
import * as D from '../functions/lib/draft.js';

const GOOD = JSON.stringify({ variants: [
    { headline: 'Our ESG report is here', body: 'Read how we cut emissions.', cta: 'Read the report', hashtags: ['ESG', '#Malaysia', 'net zero!'] },
    { headline: 'Numbers you can check', body: 'Every figure links to its source.', cta: 'See the data', hashtags: ['Transparency'] },
    { headline: 'Cleaner by design', body: 'Three years of progress.', cta: 'Learn more', hashtags: [] },
] });

/** A stand-in AI that records every call and answers with `reply` (a string, or a function of the call). */
function setup({ reply = GOOD, plan = 'business', metrics = true } = {}) {
    const calls = [], points = [];
    const ai = { run: async (model, input) => { calls.push({ model, input }); const r = typeof reply === 'function' ? reply({ model, input, n: calls.length }) : reply; if (r instanceof Error) throw r; return { response: r }; } };
    const env = makeEnv({ ai, extra: metrics ? { METRICS: { writeDataPoint: (d) => points.push(d) } } : {} });
    return { env, calls, points, plan };
}
async function owner(env, plan = 'business') {
    const a = await signUp(env, { orgName: 'Org A' });
    env.sql.prepare('UPDATE orgs SET plan = ?').run(plan);
    return a;
}
const draft = (env, cookie, body) => api(env, 'draft', 'POST', { cookie, body });
const histRow = (env) => env.sql.prepare('SELECT * FROM draft_history ORDER BY created_at DESC').get();

test.beforeEach(() => D.resetRetiredDraftModels());

// ---- the library ----

test('routing: a model per language, "polish" and "fast" win over the language, Tamil goes to the Southeast Asian model, and every slot can be swapped by an environment variable', () => {
    assert.equal(D.draftModel({}, 'en'), '@cf/meta/llama-3.3-70b-instruct-fp8-fast');
    assert.equal(D.draftModel({}, 'ms'), '@cf/aisingapore/gemma-sea-lion-v4-27b-it');
    assert.equal(D.draftModel({}, 'zh'), '@cf/qwen/qwen3.8-27b');
    assert.equal(D.draftModel({}, 'ta'), '@cf/aisingapore/gemma-sea-lion-v4-27b-it');
    assert.equal(D.draftModel({}, 'ms', 'polish'), '@cf/openai/gpt-oss-120b');
    assert.equal(D.draftModel({}, 'zh', 'fast'), '@cf/mistralai/mistral-small-3.1-24b-instruct');
    assert.equal(D.draftModel({ AI_DRAFT_MODEL_ZH: 'x/zh' }, 'zh'), 'x/zh');
    assert.equal(D.draftModel({ AI_DRAFT_MODEL_POLISH: 'x/polish' }, 'en', 'polish'), 'x/polish');
    assert.equal(D.draftModel({ AI_DRAFT_MODEL_FAST: 'x/fast' }, 'en', 'fast'), 'x/fast');
    assert.deepEqual(D.draftCandidates({}, 'en', 'standard'), ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/mistralai/mistral-small-3.1-24b-instruct'], 'no duplicates');
    assert.deepEqual(D.draftCandidates({}, 'zh', 'standard'), ['@cf/qwen/qwen3.8-27b', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/mistralai/mistral-small-3.1-24b-instruct']);
});

test('brand voice: cleaned and capped, banned words lower-cased and de-duplicated, and a request\'s own fields replace the stored ones', () => {
    const b = D.cleanBrand({ tone: '  warm   and  clear ', bannedWords: ['Cheap', 'cheap', ' Best ', '', 5], readingLevel: 'Grade 8', examples: ['One', '', 'Two', 'Three', 'Four'] });
    assert.equal(b.tone, 'warm and clear');
    assert.deepEqual(b.bannedWords, ['cheap', 'best', '5']);
    assert.equal(b.examples.length, 3);
    assert.deepEqual(D.cleanBrand(null), { tone: '', bannedWords: [], readingLevel: '', examples: [] });
    assert.deepEqual(D.cleanBrand({ banned_words: 'a, b\nc' }).bannedWords, ['a', 'b', 'c'], 'a comma or line separated string works too');
    const m = D.mergeBrand({ tone: 'stored tone', bannedWords: ['old'], readingLevel: 'Grade 6', examples: ['stored'] }, { tone: 'inline tone', bannedWords: [] });
    assert.deepEqual([m.tone, m.bannedWords, m.readingLevel, m.examples], ['inline tone', ['old'], 'Grade 6', ['stored']]);
});

test('prompts: the system prompt carries the language, tone, reading level, banned words, examples and the JSON-only rule; the user prompt the brief, format and count; formal copy runs cooler', () => {
    const sys = D.systemPrompt({ language: 'ms', brand: { tone: 'confident, warm, no jargon', bannedWords: ['murah'], readingLevel: 'Grade 7', examples: ['Kami percaya pada kejelasan.'] } });
    for (const t of [/Bahasa Malaysia/, /confident, warm, no jargon/, /Grade 7/, /Never use these words or phrases, in any form: murah/, /Example 1:\nKami percaya pada kejelasan\./, /Return ONLY valid JSON/, /\{"variants":\[\{"headline"/, /Do not invent facts/]) assert.match(sys, t);
    assert.doesNotMatch(D.systemPrompt({ language: 'en', brand: {} }), /Never use these words/);
    const user = D.userPrompt({ brief: 'Launch of our new ESG report', format: 'social', variants: 3, seed: 'abc123' });
    assert.match(user, /Write 3 variants of a social media post\./);
    assert.match(user, /Brief:\nLaunch of our new ESG report/);
    assert.match(user, /exactly 3 variants/);
    assert.equal(D.temperatureFor('formal and measured'), 0.4);
    assert.equal(D.temperatureFor('playful'), 0.8);
    assert.equal(D.temperatureFor(''), 0.8);
});

test('parsing: JSON inside code fences or prose is found, fields are trimmed and capped, hashtags are normalised, and a reply that is not usable comes back whole as one variant', () => {
    const fenced = D.parseVariants('Sure! Here you go:\n```json\n' + GOOD + '\n```\nHope that helps.');
    assert.equal(fenced.parsed, true);
    assert.equal(fenced.variants.length, 3);
    assert.deepEqual(fenced.variants[0].hashtags, ['#ESG', '#Malaysia', '#netzero']);
    assert.equal(D.parseVariants(GOOD, 2).variants.length, 2, 'capped at the number asked for');
    const rough = D.parseVariants(JSON.stringify({ variants: [null, 'x', { headline: '  Hi  ', body: '', hashtags: 'a, b #c' }, { cta: 'only a cta' }] }));
    assert.deepEqual(rough.variants.map((v) => v.headline), ['Hi'], 'unusable entries are dropped');
    assert.deepEqual(rough.variants[0].hashtags, ['#a', '#b', '#c']);
    const bad = D.parseVariants('I could not do that, sorry.');
    assert.deepEqual([bad.parsed, bad.variants.length, bad.variants[0].body, bad.variants[0].raw], [false, 1, 'I could not do that, sorry.', true]);
    assert.equal(D.parseVariants('{"variants": "nope"}').parsed, false);
    assert.equal(D.parseVariants('{ broken json').parsed, false);
});

test('reply shapes: text, a ready object, chat choices and the output list are all read', () => {
    assert.equal(D.replyText('abc'), 'abc');
    assert.equal(D.replyText({ response: 'abc' }), 'abc');
    assert.equal(D.replyText({ choices: [{ message: { content: 'abc' } }] }), 'abc');
    assert.equal(D.replyText({ output: [{ content: [{ text: 'a' }, { text: 'bc' }] }] }), 'abc');
    assert.equal(JSON.parse(D.replyText({ variants: [{ headline: 'x' }] })).variants[0].headline, 'x');
    assert.equal(D.replyText(null), '');
});

test('banned words: whole words in any case; variants that use one are left out when others are clean, and kept with a warning when none is clean', () => {
    const v = (headline, body = '') => ({ headline, body, cta: '', hashtags: [] });
    assert.deepEqual(D.bannedIn(v('A Cheap deal'), ['cheap']), ['cheap']);
    assert.deepEqual(D.bannedIn(v('Cheaper than ever'), ['cheap']), [], 'a longer word is not the banned word');
    assert.deepEqual(D.bannedIn(v('x', 'the best-in-class'), ['best-in-class']), ['best-in-class']);
    const some = D.respectBanned([v('cheap one'), v('fine one')], ['cheap']);
    assert.deepEqual(some.variants.map((x) => x.headline), ['fine one']);
    assert.equal(some.filtered, 1);
    const none = D.respectBanned([v('cheap one'), v('cheap two')], ['cheap']);
    assert.equal(none.variants.length, 2);
    assert.match(none.variants[0].warnings[0], /bans: cheap/);
    assert.equal(D.respectBanned([v('x')], []).variants.length, 1);
});

// ---- the endpoint ----

test('POST /api/draft: three variants with headline, body, call to action and hashtags; the answer never names a model; the model is recorded for the audit trail only', async () => {
    const { env, calls, points } = setup();
    const a = await owner(env);
    const r = await draft(env, a.cookie, { brief: 'Launch of our new ESG report', language: 'en' });
    assert.equal(r.status, 200);
    assert.equal(r.body.success, true);
    assert.equal(r.body.drafts.length, 3);
    assert.deepEqual(Object.keys(r.body.drafts[0]).sort(), ['body', 'cta', 'hashtags', 'headline']);
    assert.equal(r.body.language, 'en');
    assert.ok(Number.isFinite(r.body.latencyMs));
    assert.ok(!('model' in r.body));
    assert.doesNotMatch(JSON.stringify(r.body), /@cf\/|llama|qwen|sea-lion|gpt-oss|mistral/i, 'no model identity in the response');

    assert.equal(calls[0].model, '@cf/meta/llama-3.3-70b-instruct-fp8-fast');
    assert.equal(calls[0].input.max_tokens, 1200);
    assert.equal(calls[0].input.temperature, 0.8);
    const row = histRow(env);
    assert.equal(row.model, '@cf/meta/llama-3.3-70b-instruct-fp8-fast', 'the audit trail knows');
    assert.equal(row.brief, 'Launch of our new ESG report');
    assert.equal(JSON.parse(row.variants).length, 3);
    const metric = points.find((p) => p.blobs[0] === 'draft');
    assert.deepEqual(metric.blobs.slice(1, 4), ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', 'en', 'standard']);
    assert.equal(metric.doubles[1], 3, 'variants counted');
    assert.ok(points.some((p) => p.blobs[0] === 'ai.call' && p.blobs[1] === 'draft'), 'the shared AI metric is labelled as drafting');
    const audit = env.sql.prepare("SELECT action, detail FROM audit_log WHERE action = 'draft.generate'").get();
    assert.match(audit.detail, /3 variants, standard/);
});

test('routing through the endpoint: ms to the Southeast Asian model, zh to Qwen, polish to the large model, fast to the small one; formal tone runs at 0.4', async () => {
    const { env, calls } = setup();
    const a = await owner(env);
    await draft(env, a.cookie, { brief: 'b', language: 'ms' });
    await draft(env, a.cookie, { brief: 'b', language: 'zh' });
    await draft(env, a.cookie, { brief: 'b', language: 'en', quality: 'polish' });
    await draft(env, a.cookie, { brief: 'b', language: 'ms', quality: 'fast' });
    await draft(env, a.cookie, { brief: 'b', tone: 'formal' });
    assert.deepEqual(calls.map((c) => c.model), ['@cf/aisingapore/gemma-sea-lion-v4-27b-it', '@cf/qwen/qwen3.8-27b', '@cf/openai/gpt-oss-120b', '@cf/mistralai/mistral-small-3.1-24b-instruct', '@cf/meta/llama-3.3-70b-instruct-fp8-fast']);
    assert.equal(calls[4].input.temperature, 0.4);
    assert.match(calls[1].input.messages[0].content, /Simplified Chinese/);
});

test('validation: a missing or blank brief is a 400, and so are an unknown language, quality, format or number of variants; defaults are English, standard and three', async () => {
    const { env, calls } = setup();
    const a = await owner(env);
    for (const body of [{}, { brief: '   ' }, { brief: 'x'.repeat(2001) }, { brief: 'x', language: 'fr' }, { brief: 'x', quality: 'ultra' }, { brief: 'x', format: 'tweet' }, { brief: 'x', variants: 0 }, { brief: 'x', variants: 9 }, { brief: 'x', variants: 'many' }]) {
        const r = await draft(env, a.cookie, body);
        assert.equal(r.status, 400, JSON.stringify(body).slice(0, 60));
        assert.equal(r.body.success, false);
        assert.equal(typeof r.body.error, 'string');
    }
    assert.equal(calls.length, 0, 'nothing reached the model');
    await draft(env, a.cookie, { brief: 'x' });
    assert.match(calls[0].input.messages[1].content, /Write 3 variants/);
    assert.equal(histRow(env).quality, 'standard');
});

test('signed in only, and a browser POST needs X-Requested-With', async () => {
    const { env } = setup();
    const a = await owner(env);
    assert.equal((await api(env, 'draft', 'POST', { body: { brief: 'x' } })).status, 401);
    assert.equal((await api(env, 'draft', 'POST', { cookie: a.cookie, body: { brief: 'x' }, headers: { 'X-Requested-With': '' } })).status, 403);
});

test('brand voice: set by the owner, stored per organisation, applied to every draft (banned words respected), and replaced by what a request sends itself', async () => {
    const { env, calls } = setup({ reply: JSON.stringify({ variants: [
        { headline: 'A cheap launch', body: 'b', cta: 'c', hashtags: [] }, { headline: 'A careful launch', body: 'b', cta: 'c', hashtags: [] } ] }) });
    const a = await owner(env);
    const b = await signUp(env, { orgName: 'Org B' });
    assert.deepEqual((await api(env, 'brand-voice', 'GET', { cookie: a.cookie })).body, { brand: { tone: '', bannedWords: [], readingLevel: '', examples: [] }, set: false });
    const put = await api(env, 'brand-voice', 'PUT', { cookie: a.cookie, body: { tone: 'confident, warm', bannedWords: ['Cheap'], readingLevel: 'Grade 8', examples: ['We keep it simple.'] } });
    assert.equal(put.status, 200);
    assert.deepEqual((await api(env, 'brand-voice', 'GET', { cookie: a.cookie })).body.brand.bannedWords, ['cheap']);
    assert.equal((await api(env, 'brand-voice', 'GET', { cookie: b.cookie })).body.set, false, 'another organisation does not see it');
    assert.equal((await api(env, 'brand-voice', 'PUT', { cookie: a.cookie, body: { examples: 'no' } })).status, 400);

    const r = await draft(env, a.cookie, { brief: 'Launch' });
    const sys = calls[0].input.messages[0].content;
    assert.match(sys, /confident, warm/);
    assert.match(sys, /Never use these words or phrases, in any form: cheap/);
    assert.match(sys, /We keep it simple\./);
    assert.deepEqual(r.body.drafts.map((d) => d.headline), ['A careful launch'], 'the variant with a banned word is left out');
    assert.match(r.body.note, /1 variant was left out/);

    await draft(env, a.cookie, { brief: 'Launch', brand: { tone: 'playful', bannedWords: ['bold'] } });
    const sys2 = calls[1].input.messages[0].content;
    assert.match(sys2, /playful/);
    assert.match(sys2, /: bold\./);
    assert.match(sys2, /We keep it simple\./, 'fields the request leaves out come from the stored voice');
    const other = await draft(env, b.cookie, { brief: 'Launch' });
    assert.equal(other.body.drafts.length, 2, 'the other organisation has no banned words');
});

test('a reply that is not JSON is not lost: it comes back as one variant with a note', async () => {
    const { env } = setup({ reply: 'Here is a great headline and some body text but no JSON.' });
    const a = await owner(env);
    const r = await draft(env, a.cookie, { brief: 'x' });
    assert.equal(r.status, 200);
    assert.equal(r.body.drafts.length, 1);
    assert.match(r.body.drafts[0].body, /great headline/);
    assert.match(r.body.note, /shown as written/);
});

test('model trouble: a retired model (410 / 5028) is skipped and remembered; every model failing is a clean 503 with no stack trace or model name', async () => {
    const { env, calls } = setup({ reply: ({ model }) => (model === '@cf/qwen/qwen3.8-27b' ? new Error('5028: model retired (410)') : GOOD) });
    const a = await owner(env);
    const first = await draft(env, a.cookie, { brief: 'x', language: 'zh' });
    assert.equal(first.status, 200, 'the next model answered');
    assert.deepEqual(calls.map((c) => c.model), ['@cf/qwen/qwen3.8-27b', '@cf/meta/llama-3.3-70b-instruct-fp8-fast']);
    await draft(env, a.cookie, { brief: 'x', language: 'zh' });
    assert.deepEqual(calls.slice(2).map((c) => c.model), ['@cf/meta/llama-3.3-70b-instruct-fp8-fast'], 'the retired model is not asked again');

    D.resetRetiredDraftModels();
    const down = setup({ reply: () => new Error('upstream exploded at /secret/path.js:42\n    at stack') });
    const b = await owner(down.env);
    const r = await draft(down.env, b.cookie, { brief: 'x' });
    assert.equal(r.status, 503);
    assert.equal(r.body.success, false);
    assert.doesNotMatch(JSON.stringify(r.body), /exploded|secret|stack|@cf\//);
    assert.match(r.body.error, /not available right now/);
});

test('limits: 20 drafts a minute per person (429 with a retry hint), and the plan\'s monthly allowance (402)', async () => {
    const { env } = setup();
    const a = await owner(env, 'business');
    for (let i = 0; i < 20; i++) assert.equal((await draft(env, a.cookie, { brief: 'x', variants: 1 })).status, 200, 'draft ' + (i + 1));
    const limited = await draft(env, a.cookie, { brief: 'x' });
    assert.equal(limited.status, 429);
    assert.equal(limited.body.retryAfterSeconds, 60);
    assert.match(limited.body.error, /20 drafts a minute/);

    const free = setup();
    const f = await owner(free.env, 'free');
    for (let i = 0; i < 15; i++) assert.equal((await draft(free.env, f.cookie, { brief: 'x', variants: 1 })).status, 200);
    const over = await draft(free.env, f.cookie, { brief: 'x' });
    assert.equal(over.status, 402);
    assert.equal(over.body.code, 'plan_limit');
    assert.equal(over.body.metric, 'draft');
});

test('history: GET lists only this organisation\'s drafts, newest first, with no model in it; the organisation\'s data export leaves the model out too', async () => {
    const { env } = setup();
    const a = await owner(env);
    const b = await signUp(env, { orgName: 'Org B' });
    env.sql.prepare('UPDATE orgs SET plan = ?').run('business');
    await draft(env, a.cookie, { brief: 'first', variants: 1 });
    await draft(env, b.cookie, { brief: 'B secret brief', variants: 1 });
    const list = await api(env, 'draft', 'GET', { cookie: a.cookie });
    assert.deepEqual(list.body.drafts.map((d) => d.brief), ['first']);
    assert.equal(list.body.drafts[0].drafts.length, 1);
    assert.doesNotMatch(JSON.stringify(list.body), /@cf\/|B secret brief/);
    const { collectOrgData, ORG_TABLES } = await import('../functions/_lib/orgdata.js');
    assert.deepEqual(ORG_TABLES.find((t) => t.table === 'draft_history').redact, ['model']);
    const ownerOrg = env.sql.prepare("SELECT org_id FROM draft_history WHERE brief = 'first'").get().org_id;
    const exported = await collectOrgData(env, ownerOrg);
    assert.equal(exported.draft_history.length, 1);
    assert.ok(!('model' in exported.draft_history[0]));
});
