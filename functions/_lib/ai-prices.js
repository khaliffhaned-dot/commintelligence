// What a Workers AI call costs, in US dollars per million tokens: [input, output].
// Only prices that were read from Cloudflare's model pages are listed. A model with no entry has an UNKNOWN price: its cost is reported as
// null, never as a guess. Override or add prices without a deploy with the AI_PRICES variable, a JSON object:
//   {"@cf/meta/llama-3.3-70b-instruct-fp8-fast": [0.29, 2.25]}
const PRICES = {
    '@cf/qwen/qwen2.5-coder-32b-instruct': [0.66, 1.0],
    '@cf/moondream/moondream3.1-9B-A2B': [0.3, 1.0],
    '@cf/moonshotai/kimi-k2.6': [0.95, 4.0],
    '@cf/meta/llama-4-scout-17b-16e-instruct': [0.27, 0.85],
};

/** Rough token count of a value: about four characters a token. Used only when the model does not report its own usage. */
export const estimateTokens = (v) => Math.ceil(String(typeof v === 'string' ? v : JSON.stringify(v ?? '')).length / 4);

function priceOf(model, env) {
    try {
        const o = env && env.AI_PRICES ? JSON.parse(env.AI_PRICES) : null;
        if (o && Array.isArray(o[model]) && o[model].every((n) => Number.isFinite(n))) return o[model];
    } catch { /* a bad override is ignored */ }
    return PRICES[model] || null;
}

/** Cost in US dollars, or null when the price of this model is not known. */
export function estimateCostUsd(model, inputTokens, outputTokens, env) {
    const p = priceOf(model, env);
    if (!p) return null;
    return Math.round(((inputTokens * p[0] + outputTokens * p[1]) / 1e6) * 1e8) / 1e8;
}
