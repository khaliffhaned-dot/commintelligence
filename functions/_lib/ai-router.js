// One door for every AI task. A task name ("text.tagging", "vision.caption") picks the model, its fallbacks, sensible defaults
// (temperature, length) and how to read the answer; the caller gets back the result and what it cost.
//
//   const { result, model, latencyMs, cost } = await route(env, 'text.tagging', { messages }, { orgId });
//
// Every call goes through runAI, so AI Gateway, its fallback and the Analytics Engine metric ("ai.call") all apply.
import { runAIDetailed, QWEN_PREFIX, qwenConfigured } from './airun.js';

// The preferred model for each task. Chosen by testing on Malaysian headlines and drafts in English, Malay, Chinese and Tamil (Nov 2026):
// Llama 3.3 70B tags as accurately as the bigger models and is the fastest; SEA-LION v4 (AI Singapore, tuned for Southeast Asian languages)
// writes the most natural Bahasa Malaysia and keeps to [placeholders] instead of inventing facts, so it drafts; Qwen 3.8 reads images.
export const MODEL_MAP = {
    'text.tagging': '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    'text.draft': '@cf/aisingapore/gemma-sea-lion-v4-27b-it',
    'text.sentiment': '@cf/huggingface/distilbert-sst-2-int8',
    'text.summarize': '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    'text.embeddings': '@cf/baai/bge-m3',
    'vision.caption': '@cf/moondream/moondream3.1-9B-A2B',
    'vision.query': '@cf/qwen/qwen3.8-27b',
    'vision.deep': '@cf/qwen/qwen3.8-27b',
    'vision.ai_detect': '@cf/qwen/qwen3.8-27b',
    'text.explain': '@cf/meta/llama-4-scout-17b-16e-instruct',
    'text.insights': '@cf/deepseek-ai/deepseek-v4.1-flash-1017',
    'text.amec': '@cf/deepseek-ai/deepseek-v4.1-flash-1017', // the AMEC measurement guide: a reasoning model that works from the user's own gaps
    'translation': '@cf/meta/m2m100-1.2b',
    'code.extract': '@cf/qwen/qwen2.5-coder-32b-instruct',
};

const LLAMA_70B = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const SEA_LION = '@cf/aisingapore/gemma-sea-lion-v4-27b-it'; // replaces Llama 3.1 8B, which Cloudflare no longer lists
const DEEPSEEK = '@cf/deepseek-ai/deepseek-v4.1-flash-1017';
const LLAMA_VISION = '@cf/meta/llama-3.2-11b-vision-instruct';
const MOONDREAM = '@cf/moondream/moondream3.1-9B-A2B';
const LLAMA4_SCOUT = '@cf/meta/llama-4-scout-17b-16e-instruct';

// Tried in order after the preferred model fails. A model only appears here if its answer can be put in the same shape, so the caller
// never has to know which one ran. Embeddings have NO fallback on purpose: another embedding model writes vectors of a different size,
// which would corrupt the search index that already holds the first model's vectors.
export const FALLBACKS = {
    'text.tagging': [SEA_LION],
    'text.draft': [DEEPSEEK, LLAMA_70B],
    'text.sentiment': [LLAMA_70B], // asked to classify in words, then read back as { label, score }
    'text.summarize': [SEA_LION],
    'text.embeddings': [],
    'vision.caption': [LLAMA_VISION],
    'vision.query': [LLAMA4_SCOUT, LLAMA_VISION],
    'vision.deep': [LLAMA4_SCOUT, LLAMA_VISION],
    'vision.ai_detect': [LLAMA4_SCOUT, LLAMA_VISION],
    'text.explain': [LLAMA_70B],
    'text.insights': [LLAMA_70B],
    'text.amec': [LLAMA_70B],
    'translation': [],
    'code.extract': [LLAMA_70B],
};

// Defaults per task; anything the caller passes in `input` wins.
export const PRESETS = {
    'text.tagging': { temperature: 0.1, max_tokens: 2560 },
    'text.summarize': { temperature: 0.3, max_tokens: 600 },
    'text.draft': { temperature: 0.3, max_tokens: 2048 },
    'text.explain': { temperature: 0.2, max_tokens: 400 },
    'text.insights': { temperature: 0.3, max_tokens: 1500 },
    'text.amec': { temperature: 0.25, max_tokens: 2000 },
    'code.extract': { temperature: 0.1, max_tokens: 1500 },
    'vision.query': { temperature: 0.2 },
    'vision.deep': { temperature: 0.3, max_tokens: 2048 },
    'vision.ai_detect': { temperature: 0.1, max_tokens: 1024 },
};

const TIMEOUT_MS = { default: 30000, vision: 45000, draft: 45000 };
const isChat = (task) => /^(text\.(tagging|summarize|draft|explain|insights|amec)|code\.extract)$/.test(task);

export class AIRouteError extends Error {
    constructor(task, attempts) {
        super(`No model could complete "${task}".`);
        this.name = 'AIRouteError';
        this.task = task;
        this.attempts = attempts; // [{ model, error }] for logs; never shown to a customer
    }
}

/** The input a given model expects, from the input given for the task. Returns null when this model cannot be used for the input. */
function adapt(task, model, input) {
    const preset = PRESETS[task] || {};
    // DeepSeek reasons at high effort by default, which is slow for a draft.
    if (model.startsWith(QWEN_PREFIX)) return isChat(task) ? { ...preset, ...input } : null;
    if (model === DEEPSEEK) return { ...preset, ...input, reasoning_effort: 'low' };
    if (model === MODEL_MAP[task]) return { ...preset, ...input };
    // Fallbacks
    if (isChat(task)) return { ...preset, ...input };
    if (task === 'text.sentiment') {
        if (typeof input.text !== 'string') return null;
        return { messages: [
            { role: 'system', content: 'Classify the sentiment of the text as POSITIVE or NEGATIVE. Reply with one word only.' },
            { role: 'user', content: input.text.slice(0, 2000) },
        ], temperature: 0, max_tokens: 4 };
    }
    if ((task === 'vision.caption' || task === 'vision.query') && model === LLAMA_VISION) {
        if (!input.image) return null;
        const ask = task === 'vision.caption' ? 'Describe this image in one or two sentences.' : String(input.question || '').slice(0, 500);
        if (!ask) return null;
        return { messages: [{ role: 'system', content: 'You describe images accurately and briefly.' }, { role: 'user', content: ask }], image: input.image, temperature: 0.2, max_tokens: 512 };
    }
    return null;
}

/** The answer in one shape per task, whichever model produced it. */
function shape(task, model, result) {
    if (task === 'text.sentiment') {
        if (Array.isArray(result)) { // distilbert: [{label: 'POSITIVE', score}, ...]
            const best = [...result].sort((a, b) => (b.score || 0) - (a.score || 0))[0];
            return best ? { label: String(best.label).toLowerCase() === 'positive' ? 'positive' : 'negative', score: Number(best.score) || 0 } : null;
        }
        const word = String(result || '').trim().toLowerCase(); // an LLM that answered in words
        if (/^positive/.test(word)) return { label: 'positive', score: null };
        if (/^negative/.test(word)) return { label: 'negative', score: null };
        return null;
    }
    if (task === 'text.draft' || task === 'text.insights' || task === 'text.amec') { // text, whichever reply shape the model used (a reasoning model may leave content empty and answer in its reasoning)
        if (typeof result === 'string') return result.trim() ? result : null;
        const msg = result && result.choices && result.choices[0] && result.choices[0].message;
        if (msg) { const t = typeof msg.content === 'string' && msg.content.trim() ? msg.content : msg.reasoning || msg.reasoning_content || ''; return t.trim() ? t : null; }
        return result && typeof result === 'object' ? result : null; // a model that already returned the parsed JSON object
    }
    if (task === 'text.tagging') { // a reasoning model can spend its whole budget thinking and leave content null: that is a failure, so the next model answers
        const msg = result && result.choices && result.choices[0] && result.choices[0].message;
        if (msg && !(typeof msg.content === 'string' && msg.content.trim())) {
            const e = new Error('tagging_empty_content');
            e.reasoningPresent = Boolean(msg.reasoning || msg.reasoning_content);
            e.tokensOut = (result.usage && result.usage.completion_tokens) ?? null;
            throw e;
        }
        return result;
    }
    if (task === 'text.embeddings') return result && Array.isArray(result.data) ? result.data : null; // number[][]
    if (task === 'vision.caption') return { caption: typeof result === 'string' ? result : (result && result.caption) || '' };
    if (task === 'vision.query') return typeof result === 'string' ? { answer: result } : { answer: result && result.answer, reasoning: (result && result.reasoning) || null };
    return result;
}

/** Rejects if `p` takes longer than `ms`. The timer is always cleared, so a quick answer leaves nothing pending. */
const withTimeout = (p, ms) => {
    let timer;
    const limit = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timed out after ' + ms + 'ms')), ms); });
    return Promise.race([p, limit]).finally(() => clearTimeout(timer));
};

/**
 * Runs `task`. `input` is the model's own input (messages, text, image...). `options`: { orgId, cacheTtl, timeoutMs, models }.
 * Returns { result, model, latencyMs, cost: { inputTokens, outputTokens, usd, estimated }, attempts }.
 * `cost.usd` is null when the price of the model that ran is not known. Throws AIRouteError (with every attempt) if nothing worked.
 */
export async function route(env, task, input = {}, options = {}) {
    if (!MODEL_MAP[task]) throw new Error(`Unknown AI task "${task}".`);
    let chain = options.models || [MODEL_MAP[task], ...FALLBACKS[task]];
    // Opt-in: with QWEN_API_KEY set, the tasks named in QWEN_DIRECT_TASKS (comma list, or "all" for every chat task) try Alibaba's Qwen first; Workers AI stays the fallback.
    if (!options.models && isChat(task) && qwenConfigured(env) && String(env.QWEN_DIRECT_TASKS || '').split(',').map((t) => t.trim()).some((t) => t === task || t === 'all')) chain = [QWEN_PREFIX + (env.QWEN_MODEL || 'qwen4-max'), ...chain];
    const timeoutMs = options.timeoutMs || (task.startsWith('vision.') ? TIMEOUT_MS.vision : task === 'text.draft' ? TIMEOUT_MS.draft : TIMEOUT_MS.default);
    const attempts = [];
    const t0 = Date.now();
    for (const model of chain) {
        const native = adapt(task, model, input);
        if (!native) { attempts.push({ model, error: 'input cannot be used with this model' }); continue; }
        try {
            const r = await withTimeout(runAIDetailed(env, model, native, options.cacheTtl ?? 600, { task, orgId: options.orgId }), timeoutMs);
            const result = shape(task, model, r.result);
            if (result === null || result === undefined) throw new Error('empty or unreadable answer');
            return {
                result, model, latencyMs: Date.now() - t0, attempts: attempts.length + 1,
                cost: { inputTokens: r.usage.inputTokens, outputTokens: r.usage.outputTokens, usd: r.costUsd, estimated: r.usage.estimated },
            };
        } catch (e) {
            attempts.push({ model, error: String((e && e.message) || e).slice(0, 200) });
            console.warn('ai route attempt failed', task, model, attempts[attempts.length - 1].error, e && e.reasoningPresent !== undefined ? { reasoningPresent: e.reasoningPresent, tokensOut: e.tokensOut } : '');
        }
    }
    throw new AIRouteError(task, attempts);
}
