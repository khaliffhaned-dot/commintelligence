// One place that calls Workers AI. Routes through AI Gateway when available for caching/logging;
// falls back to a direct call if the gateway is not set up. Always returns the usable text/response.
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

export async function runAI(env, model, input, cacheTtlSeconds = 600) {
    if (!env.AI) throw new Error('Workers AI binding (AI) is missing');

    const opts = { gateway: { id: env.AI_GATEWAY_ID || 'default', cacheTtl: cacheTtlSeconds } };

    if (gatewayState !== 'off') {
        try {
            const out = await env.AI.run(model, input, opts);
            gatewayState = 'on';
            return normalize(out);
        } catch (e) {
            const msg = (e && e.message) || '';
            // Gateway-not-found / auth / network style errors → fall back once. Model errors rethrow.
            const isGatewayProblem = /gateway|not found|unauthorized|auth|network|fetch failed/i.test(msg);
            if (gatewayState === 'on' || !isGatewayProblem) throw e;
            gatewayState = 'off';
            console.warn('AI Gateway unavailable, continuing without it:', msg);
        }
    }

    const out = await env.AI.run(model, input);
    return normalize(out);
}
