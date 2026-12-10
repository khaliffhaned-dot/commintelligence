// Shared AI endpoint for every generator module. Cloudflare Workers AI, no API keys.
// Hardened: sign-in required (middleware), per-organisation rate limit, size caps, grounding in real stored
// headlines, one automatic retry on invalid JSON, and AI Gateway caching/logging when available.
import { json, extractJson } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { route } from '../_lib/ai-router.js';
import { semanticSearch, semanticAvailable } from '../_lib/semantic.js';
import { track } from '../_lib/metrics.js';
import { containsAny } from '../_lib/sqltext.js';
import { askVisionJson } from '../_lib/vision-models.js';
import { sniffImageMime, MODEL_READABLE } from '../_lib/imagetype.js';

// Text answers go through the router's "text.draft" task: SEA-LION v4 first, then DeepSeek V4.1 Flash, then Llama 3.3 70B if one fails.
// AI_TEXT_MODEL, when set, pins one model instead.
const MAX_PROMPT_CHARS = 20000;
// Room for a full, developed answer (the old 2048 cut richer JSON off mid-way, which then failed to parse).
const MAX_OUTPUT_TOKENS = 4096;
// What every analysis is held to, whatever the module asks for. The module's own prompt still decides the JSON keys.
const ANALYST_STANDARDS =' Work like a senior analyst. Be specific and substantive, never generic: use the actual names, organisations, places, figures and dates in the input, and quantify wherever the input allows. '
    + 'Explain the reasoning behind every rating, score and recommendation in plain words. Separate what the input or the headlines below support from what you infer, and say when you are inferring. '
    + 'Rank findings and actions by importance, make every action concrete (who does what, and by when), and state the main uncertainty or what would change your view. '
    + 'Write fully developed sentences rather than fragments and fill every field you are asked for, but keep to exactly the JSON keys requested and never invent facts, quotes, statistics or sources.';
const MAX_IMAGE_BASE64_CHARS = 6000000; // about 4.5 MB
const RATE_PER_ORG_PER_HOUR = 120;

// Words from the prompt's boilerplate that would only retrieve irrelevant headlines.
const STOP = new Set(['return', 'valid', 'object', 'objects', 'following', 'string', 'strings', 'array', 'integer', 'integers', 'generate', 'please', 'should',
    'provide', 'include', 'using', 'about', 'their', 'which', 'these', 'those', 'would', 'could', 'there', 'where', 'analysis', 'analyze', 'report', 'based',
    'example', 'single', 'brief', 'short', 'short', 'concise', 'detailed', 'paragraph', 'keys', 'structure', 'exactly', 'each', 'with', 'plausible', 'realistic',
    'current', 'recent', 'malaysia', 'malaysian', 'strategy', 'sentiment', 'overall', 'summary', 'context', 'response', 'items', 'list', 'write', 'create', 'from', 'that', 'this', 'with', 'have', 'will', 'your', 'make', 'keys', 'into', 'than', 'then', 'them', 'such', 'also', 'only', 'more', 'most', 'some', 'were', 'what', 'when', 'must', 'been', 'does', 'each', 'long', 'text', 'name', 'type', 'case', 'role', 'plan', 'data', 'high', 'good', 'like', 'main', 'next', 'time', 'user', 'view']);

/** Recent real headlines relevant to the prompt (keyword matches first, then the newest), so generated text can lean on facts. */
async function groundingHeadlines(env, prompt) {
    const words = [...new Set(prompt.toLowerCase().match(/[a-z]{4,}/g) || [])].filter((w) => !STOP.has(w)).slice(0, 6);
    const rows = [];
    // Meaning-based matches first (works across English, Malay, Chinese and Tamil), then keyword matches, then the newest.
    if (semanticAvailable(env)) {
        try { rows.push(...(await semanticSearch(env, prompt.slice(0, 500), 10)).map((r) => ({ title: r.title, source: r.source, published_at: r.published_at }))); } catch (e) { console.warn('semantic grounding failed', e && e.message); }
    }
    if (words.length) {
        const m = containsAny('title', words);
        try {
            const { results } = await env.DB.prepare(`SELECT title, source, published_at FROM items WHERE ${m.clause} ORDER BY published_at DESC LIMIT 8`).bind(...m.args).all();
            if (results) rows.push(...results);
        } catch (e) { console.warn('keyword grounding failed', e && e.message); }
    }
    try {
        const { results } = await env.DB.prepare('SELECT title, source, published_at FROM items ORDER BY published_at DESC LIMIT 6').all();
        if (results) rows.push(...results);
    } catch (e) { console.warn('recent grounding failed', e && e.message); }
    // Deduplicate by title, keep order, cap.
    const seen = new Set();
    const out = [];
    for (const r of rows) {
        const k = (r.title || '').toLowerCase();
        if (k && !seen.has(k)) { seen.add(k); out.push(r); }
        if (out.length >= 12) break;
    }
    return out;
}

function ymd(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return isNaN(d) ? String(ts).slice(0, 10) : d.toISOString().slice(0, 10);
}

export async function onRequestPost(context) {
    const { request, env, data } = context;
    if (!env.AI) return json({ error: 'Workers AI is not bound. Check wrangler.jsonc (ai.binding = "AI").' }, 500);

    let payload;
    try { payload = await request.json(); } catch { return json({ error: 'Request body must be JSON.' }, 400); }
    const prompt = payload.prompt;
    if (!prompt || typeof prompt !== 'string') return json({ error: 'Missing or invalid "prompt" in request.' }, 400);
    if (prompt.length > MAX_PROMPT_CHARS) return json({ error: 'That request is too long. Shorten the input and try again.' }, 413);

    const imageParts = Array.isArray(payload.imageParts) ? payload.imageParts : [];
    const isVision = imageParts.length > 0 && imageParts[0] && imageParts[0].data;
    if (isVision && String(imageParts[0].data || '').length > MAX_IMAGE_BASE64_CHARS) return json({ error: 'That image is too large (limit about 4.5 MB).' }, 413);
    let imageMime = 'image/jpeg';
    if (isVision) {
        let head = null;
        try { head = Uint8Array.from(atob(String(imageParts[0].data).replace(/\s+/g, '').slice(0, 64)), (c) => c.charCodeAt(0)); } catch { return json({ error: 'The image data is not valid base64.' }, 400); }
        imageMime = sniffImageMime(head);
        if (!imageMime) return json({ error: 'That file is not an image the AI can read.' }, 415);
        if (!MODEL_READABLE.includes(imageMime)) return json({ error: `The AI models cannot read ${imageMime.replace('image/', '').toUpperCase()} images directly. Save it as JPEG or PNG and try again.` }, 415);
    }

    const auth = data.auth || {};
    const orgId = auth.org && auth.org.id ? auth.org.id : 'anon';
    if (!(await allowAttempt(env, `ai:${orgId}`, RATE_PER_ORG_PER_HOUR, 3600))) {
        return json({ error: `AI request limit reached (${RATE_PER_ORG_PER_HOUR} per hour). Try again later.` }, 429);
    }
    const quota = await consume(env, auth, 'ai_request');
    if (!quota.ok) return limitResponse(quota, 'ai_request');

    const t0 = Date.now();
    let grounding = [];
    try { grounding = await groundingHeadlines(env, prompt); } catch (e) { console.warn('grounding unavailable', e && e.message); }
    const groundingText = grounding.length
        ? `\n\nRecent real Malaysian headlines you may use as factual grounding (newest first):\n${grounding.map((g) => `- [${ymd(g.published_at)}] ${g.title} (${g.source})`).join('\n')}\nDo not invent facts, quotes, statistics, people or sources. If these headlines do not cover the topic, keep claims general and say coverage is limited.`
        : '';
    const system = 'You are a senior communications analyst for Malaysia. Reply with a single valid JSON object only: no markdown, no commentary.' + ANALYST_STANDARDS + groundingText;

    const callModel = async (extraUser) => {
        const text = prompt + (extraUser || '');
        const messages = [{ role: 'system', content: system }, { role: 'user', content: text }];
        const r = await route(env, 'text.draft', { messages, max_tokens: MAX_OUTPUT_TOKENS }, { orgId, ...(env.AI_TEXT_MODEL ? { models: [env.AI_TEXT_MODEL] } : {}) });
        return r.result;
    };

    track(env, 'ai_request', [isVision ? 'vision' : 'text'], [grounding.length, prompt.length], orgId);
    if (isVision) {
        // Every vision model is asked (see _lib/vision-models.js); the answers are merged, and the response says which models answered.
        try {
            const out = await askVisionJson(env, { system, prompt, image: `data:${imageMime};base64,${imageParts[0].data}`, orgId });
            track(env, 'ai_done', ['vision'], [Date.now() - t0], orgId);
            return json({ result: out.result, grounded: grounding.length }); // which models answered stays on the server
        } catch (e) {
            console.error('Vision AI error', e && e.message);
            return json({ error: 'The image could not be analysed by the AI models. Please try again; if it keeps happening the daily AI allowance may be used up.' }, 502);
        }
    }
    try {
        let raw = await callModel();
        // runAI already normalizes to string (or structured object for some models)
        if (raw && typeof raw === 'object') {
            track(env, 'ai_done', [isVision ? 'vision' : 'text'], [Date.now() - t0], orgId);
            return json({ result: raw, grounded: grounding.length });
        }
        try {
            const parsed = extractJson(String(raw || ''));
            track(env, 'ai_done', [isVision ? 'vision' : 'text'], [Date.now() - t0], orgId);
            return json({ result: parsed, grounded: grounding.length });
        } catch {
            // One automatic retry with a firmer instruction before giving up.
            raw = await callModel('\n\nYour previous reply was not valid JSON. Reply again with ONLY the JSON object.');
            if (raw && typeof raw === 'object') {
                track(env, 'ai_done', [isVision ? 'vision' : 'text'], [Date.now() - t0], orgId);
                return json({ result: raw, grounded: grounding.length });
            }
            const parsed = extractJson(String(raw || ''));
            track(env, 'ai_done', [isVision ? 'vision' : 'text'], [Date.now() - t0], orgId);
            return json({ result: parsed, grounded: grounding.length });
        }
    } catch (e) {
        console.error('Workers AI error', e && e.message);
        // Include the provider's short reason (for example "3030: ...") so a failure can be diagnosed from the screen. It is
        // trimmed and never contains the prompt or image.
        const detail = String((e && e.message) || '').replace(/\s+/g, ' ').slice(0, 160);
        return json({ error: `The AI request failed or returned invalid output${detail ? ` (${detail})` : ''}. Please try again; if it keeps happening the daily AI allowance may be used up.` }, 502);
    }
}
