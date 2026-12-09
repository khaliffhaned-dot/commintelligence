import test from 'node:test';
import assert from 'node:assert/strict';
import { scriptOf, planBatch, replyOf, CHAINS } from '../functions/_lib/tag-routing.js';
import { classify } from '../functions/_lib/classify.js';

test('script: Chinese and Tamil headlines are told apart from English and Malay, and mixed text follows its majority', () => {
    assert.equal(scriptOf('马来西亚央行维持利率不变'), 'han');
    assert.equal(scriptOf('மலேசிய மத்திய வங்கி வட்டி விகிதத்தை மாற்றவில்லை'), 'tamil');
    assert.equal(scriptOf('Bank Negara maintains OPR at 3%'), 'default');
    assert.equal(scriptOf('Bank Negara kekalkan OPR pada 3%'), 'default');
    assert.equal(scriptOf('Maybank 推出新产品 for SMEs in Malaysia and the region today'), 'default', 'a little Chinese in an English line stays English');
    assert.equal(scriptOf('2026 12 03 %%'), 'default', 'no letters, no decision');
});

test('plan: a mixed batch is split by script, in order, and a pinned model wins for everything', () => {
    const batch = [{ text: 'English headline' }, { text: '央行维持利率' }, { text: 'மலேசிய செய்தி' }, { text: 'Berita Melayu' }, { text: '华语新闻' }];
    const plan = planBatch(batch, {});
    const by = Object.fromEntries(plan.map((p) => [p.script, p]));
    assert.deepEqual(by.han.indexes, [1, 4]); assert.deepEqual(by.tamil.indexes, [2]); assert.deepEqual(by.default.indexes, [0, 3]);
    assert.equal(by.han.models[0], '@cf/qwen/qwen3.8-27b'); assert.equal(by.tamil.models[0], '@cf/aisingapore/gemma-sea-lion-v4-27b-it');
    for (const c of [CHAINS.han, CHAINS.tamil]) assert.ok(c.includes('@cf/meta/llama-3.3-70b-instruct-fp8-fast'), 'Llama 70B stays as the backup');
    assert.equal(by.default.models, undefined, 'English and Malay keep the router\'s own chain');
    const pinned = planBatch(batch, { AI_TEXT_MODEL: '@cf/x/y' });
    assert.equal(pinned.length, 1); assert.deepEqual(pinned[0].models, ['@cf/x/y']);
});

test('reply: plain, OpenAI-style and thinking replies are all read', () => {
    assert.equal(replyOf({ response: 'a' }), 'a');
    assert.equal(replyOf({ choices: [{ message: { content: '<think>hmm</think>{"results":[]}' } }] }), '{"results":[]}');
    assert.deepEqual(replyOf({ results: [1] }), { results: [1] });
});

test('classify: each script goes to its own model and the tags come back in the original order', async () => {
    const asked = [];
    const env = { AI: { run: async (model, input) => {
        asked.push(model);
        const text = input.messages[1].content;
        const n = (text.match(/^\d+\. /gm) || []).length;
        const results = Array.from({ length: n }, (_, i) => ({ i, sector: 'Finance', sentiment: /央行/.test(text) ? 'Negative' : 'Positive', audience: 'General public', risk: 'none', risk_confidence: 0 }));
        return { response: JSON.stringify({ results }) };
    } }, DB: undefined };
    const out = await classify(env, [{ text: 'Bank news in English' }, { text: '央行维持利率' }, { text: 'Berita bank' }]);
    assert.equal(out.length, 3);
    assert.equal(out[1].sentiment, 'Negative'); assert.equal(out[0].sentiment, 'Positive'); assert.equal(out[2].sentiment, 'Positive');
    assert.ok(asked.includes('@cf/qwen/qwen3.8-27b') && asked.includes('@cf/meta/llama-3.3-70b-instruct-fp8-fast'));
});
