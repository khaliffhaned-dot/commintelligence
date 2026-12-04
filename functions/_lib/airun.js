// One place that calls Workers AI. Routes through AI Gateway when available for caching/logging;
// falls back to a direct call if the gateway is not set up. Always returns the usable text/response.
// Every call is also written to Analytics Engine (event "ai.call": task, model, outcome; latency, tokens, cost) so spend can be tracked.
import { track } from './metrics.js';
import { estimateCostUsd, estimateTokens } from './ai-prices.js';

let gatewayState = 'unknown'; // unknown | on | off  (remembered for the life of this isolate)

/** Extract the usable payload from a Workers AI response. */
function normalize(out) {
    if (out == null) return out;
    if (typeof out === 'string') return out;
    if (typeof out === 'object') {
        // Chat / text models: { response: "..." } or { result: { response: "..." } }
        if (typeof out.response === 'string') return out.response;
        // When the model has already parsed its JSON reply, `response` is an object (llama-3.2 vision does this when the
        // prompt asks for JSON). Return that object, not the whole envelope with tool_calls and usage around it.
        if (out.response && typeof out.response === 'object' && !Array.isArray(out.response)) return out.response;
        if (out.result && typeof out.result.response === 'string') return out.result.response;
        if (typeof out.result === 'string') return out.result;
        // Embeddings and other structured results: return as-is
        return out;
    }
    return out;
}

/** Model ids that start with "qwen:" go straight to Alibaba's Qwen API (OpenAI-compatible); the key is the QWEN_API_KEY secret. Text chat only. */
export const QWEN_PREFIX = 'qwen:';
export const qwenConfigured = (env) => !!env.QWEN_API_KEY;
async function callQwen(env, model, input) {
    if (!env.QWEN_API_KEY) throw new Error('QWEN_API_KEY is not set');
    // Qwen Cloud's Anthropic-style Messages API: POST {base}/v1/messages
    const base = String(env.QWEN_BASE_URL || 'https://ap-southeast-1.maas.qwencloudapi.com/apps/anthropic').replace(/\/+$/, '');
    if (!/^https:\/\//.test(base)) throw new Error('QWEN_BASE_URL must be https');
    if (!Array.isArray(input.messages)) throw new Error('Qwen direct takes chat messages only');
    const system = input.messages.filter((m) => m.role === 'system').map((m) => String(m.content)).join('\n\n');
    const messages = input.messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content) }));
    const body = { model: model.slice(QWEN_PREFIX.length), max_tokens: input.max_tokens || 1024, messages };
    if (system) body.system = system;
    if (typeof input.temperature === 'number') body.temperature = input.temperature;
    const r = await fetch(base + '/v1/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': env.QWEN_API_KEY, Authorization: 'Bearer ' + env.QWEN_API_KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error('qwen_' + r.status);
    const j = await r.json();
    const text = (Array.isArray(j.content) ? j.content : []).filter((b) => b && b.type === 'text').map((b) => b.text).join('');
    // Reshaped like the Workers AI chat models, so the rest of the router reads it unchanged.
    return { choices: [{ message: { content: text } }], usage: { prompt_tokens: j.usage && j.usage.input_tokens, completion_tokens: j.usage && j.usage.output_tokens } };
}

async function callWithGateway(env, model, input, cacheTtlSeconds) {
    if (model.startsWith(QWEN_PREFIX)) return callQwen(env, model, input);
    const opts = { gateway: { id: env.AI_GATEWAY_ID || 'default', cacheTtl: cacheTtlSeconds } };

    if (gatewayState !== 'off') {
        try {
            const out = await env.AI.run(model, input, opts);
            gatewayState = 'on';
            return out;
        } catch (e) {
            const msg = (e && e.message) || '';
            // Gateway-not-found / auth / network style errors → fall back once. Model errors rethrow.
            const isGatewayProblem = /gateway|not found|unauthorized|auth|network|fetch failed/i.test(msg);
            if (gatewayState === 'on' || !isGatewayProblem) throw e;
            gatewayState = 'off';
            console.warn('AI Gateway unavailable, continuing without it:', msg);
        }
    }
    return env.AI.run(model, input);
}

/** The model's own token counts when it reports them (text models do), otherwise an estimate. */
function usageOf(raw, input, result) {
    const u = raw && typeof raw === 'object' && raw.usage;
    if (u && Number.isFinite(u.prompt_tokens)) return { inputTokens: u.prompt_tokens, outputTokens: Number(u.completion_tokens) || 0, estimated: false };
    return { inputTokens: estimateTokens(input), outputTokens: estimateTokens(result), estimated: true };
}

/**
 * Runs a model and says what it cost. `meta` is { task, orgId } and only labels the metric. Returns { result, usage, latencyMs, costUsd }.
 * A metrics failure never breaks the call.
 */
export async function runAIDetailed(env, model, input, cacheTtlSeconds = 600, meta = {}) {
    if (!env.AI && !model.startsWith(QWEN_PREFIX)) throw new Error('Workers AI binding (AI) is missing');
    const t0 = Date.now();
    let raw;
    try {
        raw = await callWithGateway(env, model, input, cacheTtlSeconds);
    } catch (e) {
        track(env, 'ai.call', [meta.task || 'unlabelled', model, 'error'], [Date.now() - t0, 0, 0, 0], meta.orgId || 'system');
        throw e;
    }
    const result = normalize(raw);
    const latencyMs = Date.now() - t0;
    const usage = usageOf(raw, input, result);
    const costUsd = estimateCostUsd(model, usage.inputTokens, usage.outputTokens, env);
    track(env, 'ai.call', [meta.task || 'unlabelled', model, 'ok'], [latencyMs, usage.inputTokens, usage.outputTokens, costUsd ?? 0], meta.orgId || 'system');
    return { result, usage, latencyMs, costUsd };
}

/** Like runAIDetailed, but returns the model's whole reply (with tool_calls / choices) instead of only its text. For tool-using agents. */
export async function runAIRaw(env, model, input, meta = {}) {
    if (!env.AI && !model.startsWith(QWEN_PREFIX)) throw new Error('Workers AI binding (AI) is missing');
    const t0 = Date.now();
    let raw;
    try {
        raw = await callWithGateway(env, model, input, 0); // never cached: each turn depends on the conversation so far
    } catch (e) {
        track(env, 'ai.call', [meta.task || 'unlabelled', model, 'error'], [Date.now() - t0, 0, 0, 0], meta.orgId || 'system');
        throw e;
    }
    const usage = usageOf(raw, input, normalize(raw));
    const costUsd = estimateCostUsd(model, usage.inputTokens, usage.outputTokens, env);
    track(env, 'ai.call', [meta.task || 'unlabelled', model, 'ok'], [Date.now() - t0, usage.inputTokens, usage.outputTokens, costUsd ?? 0], meta.orgId || 'system');
    return { raw, usage, costUsd };
}

export async function runAI(env, model, input, cacheTtlSeconds = 600, meta = {}) {
    return (await runAIDetailed(env, model, input, cacheTtlSeconds, meta)).result;
}
