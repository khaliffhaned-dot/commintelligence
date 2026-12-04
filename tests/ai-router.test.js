import test from 'node:test';
import assert from 'node:assert/strict';
import { route, MODEL_MAP, FALLBACKS, AIRouteError } from '../functions/_lib/ai-router.js';
import { estimateCostUsd } from '../functions/_lib/ai-prices.js';

const LLAMA_70B = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const LLAMA_8B = '@cf/aisingapore/gemma-sea-lion-v4-27b-it';

/** A fake environment: `script(model, input)` decides each answer; every call and every metric is recorded. */
const makeEnv = (script, extra = {}) => {
    const calls = [], points = [];
    return {
        calls, points,
        AI: { run: async (model, input) => { calls.push({ model, input }); return script(model, input); } },
        METRICS: { writeDataPoint: (p) => points.push(p) },
        ...extra,
    };
};
const chat = (text, usage) => ({ response: text, ...(usage ? { usage } : {}) });

test('the model map is the one specified, task by task', () => {
    assert.deepEqual(MODEL_MAP, {
        'text.tagging': LLAMA_70B,
        'text.draft': '@cf/aisingapore/gemma-sea-lion-v4-27b-it',
        'text.sentiment': '@cf/huggingface/distilbert-sst-2-int8',
        'text.summarize': LLAMA_70B,
        'text.embeddings': '@cf/baai/bge-m3',
        'vision.caption': '@cf/moondream/moondream3.1-9B-A2B',
        'vision.query': '@cf/qwen/qwen3.8-27b',
        'vision.deep': '@cf/qwen/qwen3.8-27b',
        'vision.ai_detect': '@cf/qwen/qwen3.8-27b',
        'text.explain': '@cf/meta/llama-4-scout-17b-16e-instruct',
        'text.insights': '@cf/deepseek-ai/deepseek-v4.1-flash-1017',
        'text.amec': '@cf/deepseek-ai/deepseek-v4.1-flash-1017',
        'translation': '@cf/meta/m2m100-1.2b',
        'code.extract': '@cf/qwen/qwen2.5-coder-32b-instruct',
    });
    assert.deepEqual(Object.keys(FALLBACKS).sort(), Object.keys(MODEL_MAP).sort(), 'every task states its fallbacks, even if there are none');
});

test('route: returns the result, the model, the latency and what it cost', async () => {
    const env = makeEnv(() => chat('{"ok":1}', { prompt_tokens: 120, completion_tokens: 30 }));
    const r = await route(env, 'text.tagging', { messages: [{ role: 'user', content: 'tag this' }] });
    assert.equal(r.result, '{"ok":1}');
    assert.equal(r.model, LLAMA_70B);
    assert.equal(r.attempts, 1);
    assert.ok(Number.isFinite(r.latencyMs));
    assert.deepEqual([r.cost.inputTokens, r.cost.outputTokens, r.cost.estimated], [120, 30, false], 'the model\'s own token counts are used');
    assert.equal(r.cost.usd, null, 'no verified price for this model, so no invented cost');
});

test('route: cost in dollars where the price is known, and an override lets you add one', async () => {
    assert.equal(estimateCostUsd('@cf/qwen/qwen2.5-coder-32b-instruct', 1000, 500), 0.00116); // $0.66 in, $1.00 out, per million tokens
    assert.equal(estimateCostUsd('@cf/some/unknown', 1000, 1000), null);
    const env = makeEnv(() => chat('x', { prompt_tokens: 1_000_000, completion_tokens: 1_000_000 }), { AI_PRICES: JSON.stringify({ [LLAMA_70B]: [0.29, 2.25] }) });
    const r = await route(env, 'text.summarize', { messages: [{ role: 'user', content: 's' }] });
    assert.equal(r.cost.usd, 2.54);
    assert.equal(estimateCostUsd(LLAMA_70B, 10, 10, { AI_PRICES: 'not json' }), null, 'a broken override is ignored, not fatal');
});

test('route: task presets are applied, and the caller\'s own values win', async () => {
    const env = makeEnv(() => chat('x'));
    await route(env, 'text.tagging', { messages: [] });
    assert.equal(env.calls[0].input.temperature, 0.1);
    assert.equal(env.calls[0].input.max_tokens, 2560);
    await route(env, 'text.tagging', { messages: [], temperature: 0.9, max_tokens: 50 });
    assert.equal(env.calls[1].input.temperature, 0.9);
    assert.equal(env.calls[1].input.max_tokens, 50);
});

test('route: when the preferred model fails, the next one answers, and the caller can see it happened', async () => {
    const env = makeEnv((model) => { if (model === LLAMA_70B) throw new Error('3030: overloaded'); return chat('from the backup'); });
    const r = await route(env, 'text.tagging', { messages: [] });
    assert.equal(r.result, 'from the backup');
    assert.equal(r.model, LLAMA_8B);
    assert.equal(r.attempts, 2);
    assert.deepEqual(env.calls.map((c) => c.model), [LLAMA_70B, LLAMA_8B]);
});

test('tagging: a reasoning model that leaves content null counts as a failure, and the next model answers (no retry loop)', async () => {
    const QWEN = '@cf/qwen/qwen3.8-27b';
    const nul = { choices: [{ message: { role: 'assistant', content: null, reasoning: 'We need to classify...' } }], usage: { completion_tokens: 2560 } };
    const env = makeEnv((model) => (model === QWEN ? nul : chat('{"results":[]}')));
    const r = await route(env, 'text.tagging', { messages: [] }, { models: [QWEN, LLAMA_70B] });
    assert.equal(r.model, LLAMA_70B);
    assert.equal(r.attempts, 2);
    assert.deepEqual(env.calls.map((c) => c.model), [QWEN, LLAMA_70B], 'one call per model, never the same batch four times');
    const err = await route(makeEnv(() => nul), 'text.tagging', { messages: [] }, { models: [QWEN, LLAMA_70B] }).catch((e) => e);
    assert.equal(err.name, 'AIRouteError');
    assert.deepEqual(err.attempts.map((a) => a.error), ['tagging_empty_content', 'tagging_empty_content']);
});

test('tagging keeps its token budget (not raised to hide reasoning output), and the Chinese chain is two models at most', async () => {
    const { PRESETS } = await import('../functions/_lib/ai-router.js');
    const { CHAINS } = await import('../functions/_lib/tag-routing.js');
    assert.equal(PRESETS['text.tagging'].max_tokens, 2560);
    assert.ok(CHAINS.han.length <= 2 && CHAINS.tamil.length <= 2);
});

test('route: when nothing works it throws with every attempt, and the message leaks nothing', async () => {
    const env = makeEnv(() => { throw new Error('secret provider detail 3030'); });
    await assert.rejects(route(env, 'text.tagging', { messages: [] }), (e) => {
        assert.ok(e instanceof AIRouteError);
        assert.equal(e.attempts.length, 2);
        assert.ok(!/3030|secret/.test(e.message), 'the message is safe to show');
        assert.match(e.attempts[0].error, /3030/, 'the detail is kept for the logs');
        return true;
    });
});

test('route: a model that never answers is abandoned after the timeout', async () => {
    const env = makeEnv((model) => (model === LLAMA_70B ? new Promise(() => {}) : chat('late but fine')));
    const r = await route(env, 'text.summarize', { messages: [] }, { timeoutMs: 25 });
    assert.equal(r.model, LLAMA_8B);
});

test('embeddings have no fallback model: a different one would write vectors the index cannot hold', async () => {
    const env = makeEnv(() => { throw new Error('down'); });
    await assert.rejects(route(env, 'text.embeddings', { text: ['a'] }), (e) => e.attempts.length === 1);
    assert.equal(env.calls.length, 1, 'no second model was tried');
    const ok = await route(makeEnv(() => ({ shape: [1, 2], data: [[0.1, 0.2]] })), 'text.embeddings', { text: ['a'] });
    assert.deepEqual(ok.result, [[0.1, 0.2]]);
});

test('sentiment: one shape whichever model answers', async () => {
    const primary = await route(makeEnv(() => [{ label: 'NEGATIVE', score: 0.2 }, { label: 'POSITIVE', score: 0.8 }]), 'text.sentiment', { text: 'great news' });
    assert.deepEqual(primary.result, { label: 'positive', score: 0.8 });
    const env = makeEnv((model) => { if (/distilbert/.test(model)) throw new Error('down'); return chat('NEGATIVE'); });
    const backup = await route(env, 'text.sentiment', { text: 'terrible' });
    assert.deepEqual(backup.result, { label: 'negative', score: null });
    assert.equal(backup.model, LLAMA_70B);
    assert.equal((await route(makeEnv(() => chat('maybe')), 'text.sentiment', { text: 'x' }).catch((e) => e)).name, 'AIRouteError', 'an unreadable answer is a failure, not a guess');
});

test('vision: captions and questions come back in one shape, with a vision-language fallback', async () => {
    const img = 'https://example.com/a.jpg';
    const caption = await route(makeEnv(() => ({ caption: 'A red car' })), 'vision.caption', { task: 'caption', image: img });
    assert.deepEqual(caption.result, { caption: 'A red car' });
    const env = makeEnv((model) => { if (/moondream/.test(model)) throw new Error('down'); return chat('A blue bus'); });
    const fb = await route(env, 'vision.caption', { task: 'caption', image: img });
    assert.deepEqual(fb.result, { caption: 'A blue bus' });
    assert.equal(env.calls[1].input.image, img, 'the image is passed to the fallback');
    assert.ok(Array.isArray(env.calls[1].input.messages), 'and the request is rebuilt in that model\'s own shape');
    const noImage = await route(makeEnv(() => { throw new Error('down'); }), 'vision.caption', { task: 'caption' }).catch((e) => e);
    assert.match(noImage.attempts[1].error, /cannot be used/, 'a fallback that cannot take the input is skipped');
});

test('every call writes a metric: task, model, outcome, latency, tokens and cost', async () => {
    const env = makeEnv((model) => { if (model === LLAMA_70B) throw new Error('down'); return chat('ok', { prompt_tokens: 10, completion_tokens: 5 }); });
    await route(env, 'text.tagging', { messages: [] }, { orgId: 'org-1' });
    assert.equal(env.points.length, 2, 'the failed attempt and the one that worked');
    const [bad, good] = env.points;
    assert.deepEqual(bad.blobs, ['ai.call', 'text.tagging', LLAMA_70B, 'error']);
    assert.deepEqual(good.blobs, ['ai.call', 'text.tagging', LLAMA_8B, 'ok']);
    assert.deepEqual(good.doubles.slice(1), [10, 5, 0], 'input tokens, output tokens, cost (0 when the price is unknown)');
    assert.deepEqual(good.indexes, ['org-1']);
});

test('route: an unknown task is a programming error, and a missing binding says so', async () => {
    await assert.rejects(route(makeEnv(() => chat('x')), 'text.telepathy', {}), /Unknown AI task/);
    const r = await route({ AI: undefined }, 'text.tagging', {}).catch((e) => e);
    assert.equal(r.name, 'AIRouteError');
    assert.match(r.attempts[0].error, /binding/);
});

test('text.draft: SEA-LION first, then DeepSeek (asked to reason briefly), then Llama 3.3 70B; text is read from any reply shape', async () => {
    assert.deepEqual(FALLBACKS['text.draft'], ['@cf/deepseek-ai/deepseek-v4.1-flash-1017', '@cf/meta/llama-3.3-70b-instruct-fp8-fast']);
    const seen = [];
    const env = { AI: { run: async (model, input) => { seen.push({ model, input }); if (model.includes('sea-lion')) throw new Error('busy'); return { choices: [{ message: { content: null, reasoning: '{"ok":true}' } }] }; } } };
    const r = await route(env, 'text.draft', { messages: [{ role: 'user', content: 'x' }] });
    assert.equal(r.model, '@cf/deepseek-ai/deepseek-v4.1-flash-1017');
    assert.equal(r.result, '{"ok":true}', 'a reasoning model that left content empty is read from its reasoning');
    assert.equal(seen[1].input.reasoning_effort, 'low');
    assert.ok(!Object.values(MODEL_MAP).some((m) => /kimi-k2\.6|llama-3\.1-8b/.test(m)), 'no model Cloudflare no longer lists');
});

test('direct Qwen is opt-in per task, tried first, and Workers AI stays the fallback', async () => {
    const realFetch = globalThis.fetch;
    const seen = [];
    globalThis.fetch = async (url, init) => { seen.push({ url, auth: init.headers.Authorization, body: JSON.parse(init.body) }); return new Response(JSON.stringify({ content: [{ type: 'thinking', thinking: '..' }, { type: 'text', text: 'qwen says hi' }], usage: { input_tokens: 5, output_tokens: 3 } }), { status: 200 }); };
    try {
        const messages = [{ role: 'user', content: 'hello' }];
        // key set but the task is not listed: Workers AI answers, Qwen is never called
        let env = makeEnv(() => chat('cf'), { QWEN_API_KEY: 'k' });
        let out = await route(env, 'text.draft', { messages });
        assert.equal(out.model, MODEL_MAP['text.draft']); assert.equal(seen.length, 0);
        // listed: Qwen answers first, with the key sent only in the header
        env = makeEnv(() => chat('cf'), { QWEN_API_KEY: 'k', QWEN_DIRECT_TASKS: 'text.draft, text.insights', QWEN_MODEL: 'qwen-max' });
        out = await route(env, 'text.draft', { messages });
        assert.equal(out.model, 'qwen:qwen-max');
        assert.equal(seen[0].auth, 'Bearer k'); assert.match(seen[0].url, /\/apps\/anthropic\/v1\/messages$/); assert.equal(out.result, 'qwen says hi'); assert.equal(seen[0].body.model, 'qwen-max'); assert.equal(env.calls.length, 0);
        // Qwen fails: Workers AI takes over
        globalThis.fetch = async () => new Response('no', { status: 500 });
        env = makeEnv(() => chat('cf'), { QWEN_API_KEY: 'k', QWEN_DIRECT_TASKS: 'text.draft' });
        out = await route(env, 'text.draft', { messages });
        assert.equal(out.model, MODEL_MAP['text.draft']); assert.equal(out.attempts, 2);
        // "all" turns it on for every chat task
        globalThis.fetch = async (url, init) => { seen.push({ url, auth: init.headers.Authorization, body: JSON.parse(init.body) }); return new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200 }); };
        env = makeEnv(() => chat('cf'), { QWEN_API_KEY: 'k', QWEN_DIRECT_TASKS: 'all' });
        assert.equal((await route(env, 'text.insights', { messages })).model, 'qwen:qwen4-max');
        // not a chat task: never routed to Qwen
        env = makeEnv(() => [{ label: 'POSITIVE', score: 0.9 }], { QWEN_API_KEY: 'k', QWEN_DIRECT_TASKS: 'text.sentiment' });
        out = await route(env, 'text.sentiment', { text: 'good' });
        assert.equal(out.model, MODEL_MAP['text.sentiment']);
    } finally { globalThis.fetch = realFetch; }
});
