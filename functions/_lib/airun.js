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

async function callWithGateway(env, model, input, cacheTtlSeconds) {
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
    if (!env.AI) throw new Error('Workers AI binding (AI) is missing');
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
    if (!env.AI) throw new Error('Workers AI binding (AI) is missing');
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
