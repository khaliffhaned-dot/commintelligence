// Which model tags which headlines. Llama 3.3 70B is the default and the fastest, but Meta does not list Chinese or Tamil among its
// supported languages. So a headline written mostly in Chinese characters goes to Qwen (strongest on Chinese), and one written mostly in
// Tamil script goes to SEA-LION (built for Southeast Asian languages, Tamil included). Each keeps Llama 70B as its backup, so a batch
// is never lost. Everything else (English, Malay, mixed) is unchanged. An operator's AI_TEXT_MODEL still pins one model for everything.

const LLAMA_70B = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const SEA_LION = '@cf/aisingapore/gemma-sea-lion-v4-27b-it';
const QWEN = '@cf/qwen/qwen3.8-27b';

export const CHAINS = {
    han: [QWEN, LLAMA_70B], // two attempts at most: Qwen reasons, so a null answer falls straight to Llama 70B
    tamil: [SEA_LION, LLAMA_70B],
    default: undefined, // the router's own chain for the task
};

const HAN = /[㐀-䶿一-鿿豈-﫿]/g;
const TAMIL = /[஀-௿]/g;
const LETTERS = /\p{L}/gu;

/** 'han', 'tamil' or 'default': the script most of the letters in the text are written in (at least 40% of them). */
export function scriptOf(text) {
    const t = String(text || '');
    const letters = (t.match(LETTERS) || []).length;
    if (!letters) return 'default';
    if ((t.match(HAN) || []).length / letters >= 0.4) return 'han';
    if ((t.match(TAMIL) || []).length / letters >= 0.4) return 'tamil';
    return 'default';
}

/** Splits a batch by script so each part goes to its own model. Returns [{ script, models, indexes }], only for parts that have items. */
export function planBatch(batch, env = {}) {
    if (env && env.AI_TEXT_MODEL) return [{ script: 'pinned', models: [env.AI_TEXT_MODEL], indexes: batch.map((_, i) => i) }];
    const parts = { han: [], tamil: [], default: [] };
    batch.forEach((it, i) => parts[scriptOf(it && it.text)].push(i));
    return Object.entries(parts).filter(([, ix]) => ix.length).map(([script, indexes]) => ({ script, models: CHAINS[script], indexes }));
}

/** The reply as one string or object: a model may answer { response }, an OpenAI-style { choices }, or plain text; thinking is dropped. */
export function replyOf(out) {
    if (out && out.response !== undefined) return out.response;
    const msg = out && out.choices && out.choices[0] && out.choices[0].message;
    if (msg) {
        const t = typeof msg.content === 'string' && msg.content.trim() ? msg.content : '';
        return t.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    }
    return out;
}
