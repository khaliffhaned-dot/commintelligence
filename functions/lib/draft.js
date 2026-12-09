/**
 * commet — Campaign Drafting Library
 *
 * draftCampaign(env, input) writes campaign copy (headline, body, call to action, hashtags) in the language asked for, in the
 * organisation's voice, and returns it as structured variants. The model is chosen by language and quality, and every slot can be
 * pointed at another model with an environment variable (AI_DRAFT_MODEL_EN / _MS / _ZH / _POLISH / _FAST) without a code change.
 * A model Cloudflare has retired (HTTP 410, code 5028) is remembered for the life of the isolate and not asked again, and the next
 * model in line answers instead, so a retired model costs nothing and never fails a request.
 * The model that wrote a draft is returned to the caller of this library for the audit trail. It is not for the browser.
 */
import { runAIDetailed } from '../_lib/airun.js';

export const DRAFT_MODELS = {
    en: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    ms: '@cf/aisingapore/gemma-sea-lion-v4-27b-it', // also the model for Tamil: it is built for Southeast Asian languages
    zh: '@cf/qwen/qwen3.8-27b',
    polish: '@cf/openai/gpt-oss-120b', // only when quality is "polish"
    fast: '@cf/mistralai/mistral-small-3.1-24b-instruct', // only when quality is "fast"
};
export const LANGUAGES = { en: 'English', ms: 'Bahasa Malaysia', zh: 'Simplified Chinese', ta: 'Tamil' };
export const QUALITIES = ['standard', 'fast', 'polish'];
export const FORMATS = {
    general: 'general campaign copy',
    social: 'a social media post',
    press: 'a press release lead',
    email: 'an email to journalists or customers',
    ad: 'a short advertisement',
    holding: 'a calm, non-committal holding statement for media or stakeholders',
};
export const MAX_VARIANTS = 5;
export const MAX_BRIEF = 2000;

const slotEnv = { en: 'AI_DRAFT_MODEL_EN', ms: 'AI_DRAFT_MODEL_MS', zh: 'AI_DRAFT_MODEL_ZH', polish: 'AI_DRAFT_MODEL_POLISH', fast: 'AI_DRAFT_MODEL_FAST' };
const slotFor = (language, quality) => (quality === 'polish' ? 'polish' : quality === 'fast' ? 'fast' : language === 'ta' ? 'ms' : language);
const modelOf = (env, slot) => (env && env[slotEnv[slot]]) || DRAFT_MODELS[slot];

/** The model for this language and quality. "polish" and "fast" win over the language; Tamil goes to the Southeast Asian model. */
export const draftModel = (env, language = 'en', quality = 'standard') => modelOf(env, slotFor(language, quality));

/** Models to try, in order: the chosen one, then the everyday English model, then the fast one. Duplicates are dropped. */
export function draftCandidates(env, language, quality) {
    return [...new Set([draftModel(env, language, quality), modelOf(env, 'en'), modelOf(env, 'fast')])];
}

const retired = new Set();
export const resetRetiredDraftModels = () => retired.clear();
const isGone = (e) => /(410|5028)|gone|deprecat|retired/i.test(String((e && e.message) || e));

export class DraftError extends Error {
    constructor(message, status = 503) { super(message); this.name = 'DraftError'; this.status = status; }
}

// --- brand voice ---

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const list = (v, count, len) => (Array.isArray(v) ? v : typeof v === 'string' && v.trim() ? v.split(/[\n,]/) : []).map((x) => clip(x, len)).filter(Boolean).slice(0, count);

/** A brand voice with every field trimmed, capped and in the right shape. Anything missing becomes empty. */
export function cleanBrand(b) {
    const x = b && typeof b === 'object' ? b : {};
    return {
        tone: clip(x.tone, 120),
        bannedWords: [...new Set(list(x.bannedWords ?? x.banned_words, 30, 40).map((w) => w.toLowerCase()))],
        readingLevel: clip(x.readingLevel ?? x.reading_level, 60),
        examples: (Array.isArray(x.examples) ? x.examples : []).map((e) => String(e ?? '').replace(/\s+\n/g, '\n').trim().slice(0, 600)).filter(Boolean).slice(0, 3),
    };
}

/** Stored voice as the base; whatever the request sets by itself (a non-empty field) replaces it. */
export function mergeBrand(stored, inline) {
    const a = cleanBrand(stored), b = cleanBrand(inline);
    return { tone: b.tone || a.tone, bannedWords: b.bannedWords.length ? b.bannedWords : a.bannedWords, readingLevel: b.readingLevel || a.readingLevel, examples: b.examples.length ? b.examples : a.examples };
}

// --- the prompts ---

export function systemPrompt({ language, brand, holding }) {
    const b = cleanBrand(brand);
    const lines = [
        holding
            ? 'You are a senior communications adviser writing a calm holding statement for a Malaysian organisation.'
            : 'You are a senior copywriter at a Malaysian communications agency.',
        `Write every word of the copy in ${LANGUAGES[language] || 'English'}.`,
        `Voice: ${b.tone || (holding ? 'calm, factual and non-committal' : 'clear, confident and warm, with no jargon')}.`,
        `Reading level: ${b.readingLevel || 'plain language that most adults read easily'}.`,
    ];
    if (b.bannedWords.length) lines.push(`Never use these words or phrases, in any form: ${b.bannedWords.join(', ')}.`);
    if (holding) {
        lines.push(
            'This is a holding statement only. Do not admit liability, speculate about causes, promise outcomes, or invent facts.',
            'Acknowledge that the organisation is aware, say that the matter is being looked into, and note that further information will be shared when available.',
            'Keep the tone measured. Do not use dramatic language.',
        );
    } else {
        lines.push('Do not invent facts, figures, quotes, awards or claims that the brief does not give. Where a detail is missing, write a placeholder in square brackets such as [figure].');
    }
    if (b.examples.length) lines.push('Examples of past copy in this brand\'s voice. Match their tone and rhythm, but do not copy them:', ...b.examples.map((e, i) => `Example ${i + 1}:\n${e}`));
    lines.push(
        'Return ONLY valid JSON and nothing else: no markdown, no code fences, no commentary. Use exactly this shape:',
        '{"variants":[{"headline":"...","body":"...","cta":"...","hashtags":["..."]}]}',
        holding
            ? 'Each variant is a different measured wording of the same holding position. "hashtags" may be empty.'
            : 'Each variant takes a different angle. "hashtags" is an array of short hashtags without spaces.',
    );
    return lines.join('\n');
}

export function userPrompt({ brief, format, variants, seed, holding }) {
    const kind = holding ? FORMATS.holding : (FORMATS[format] || FORMATS.general);
    return [`Write ${variants} variant${variants === 1 ? '' : 's'} of ${kind}.`, '', 'Brief:', brief, '', `Return exactly ${variants} variant${variants === 1 ? '' : 's'} in the JSON shape described.`, `(Variation seed: ${seed})`].join('\n');
}

/** Formal or holding copy is written more carefully (0.4); everything else is allowed to be more creative (0.8). */
export const temperatureFor = (tone, holding) => (holding || /\bformal\b/i.test(String(tone || '')) ? 0.4 : 0.8);

// --- reading what came back ---

/** The model's reply as text, whatever shape the platform wrapped it in. Objects that already hold variants are returned as they are. */
export function replyText(result) {
    if (typeof result === 'string') return result;
    if (!result || typeof result !== 'object') return '';
    if (Array.isArray(result.variants)) return JSON.stringify(result);
    const choice = result.choices && result.choices[0];
    if (choice && choice.message && typeof choice.message.content === 'string') return choice.message.content;
    if (typeof result.response === 'string') return result.response;
    if (Array.isArray(result.output)) {
        const text = result.output.flatMap((o) => (Array.isArray(o.content) ? o.content : [])).map((c) => (c && typeof c.text === 'string' ? c.text : '')).join('');
        if (text) return text;
    }
    return '';
}

export const hashtag = (h) => { const t = String(h ?? '').replace(/[^\p{L}\p{N}_]/gu, ''); return t ? '#' + t.slice(0, 40) : ''; };

function cleanVariant(v) {
    if (!v || typeof v !== 'object') return null;
    const headline = clip(v.headline, 200), body = String(v.body ?? '').trim().slice(0, 3000), cta = clip(v.cta, 120);
    if (!headline && !body) return null;
    const seen = new Set();
    const hashtags = (Array.isArray(v.hashtags) ? v.hashtags : typeof v.hashtags === 'string' ? v.hashtags.split(/[\s,]+/) : []).map(hashtag).filter((h) => h && !seen.has(h.toLowerCase()) && seen.add(h.toLowerCase())).slice(0, 8);
    return { headline, body, cta, hashtags };
}

/**
 * Pulls the variants out of a reply: finds the JSON object even if there is prose or code fences around it, checks its shape and
 * trims every field. If nothing usable is found, the raw text comes back as one variant so the person never loses what was written.
 */
export function parseVariants(text, max = MAX_VARIANTS) {
    const raw = String(text || '').trim();
    const m = raw.replace(/```(?:json)?/gi, '').match(/\{[\s\S]*\}/);
    if (m) {
        try {
            const obj = JSON.parse(m[0]);
            const out = (Array.isArray(obj && obj.variants) ? obj.variants : []).map(cleanVariant).filter(Boolean).slice(0, max);
            if (out.length) return { variants: out, parsed: true };
        } catch { /* fall through to the raw text */ }
    }
    return { variants: [{ headline: '', body: raw.slice(0, 3000), cta: '', hashtags: [], raw: true }], parsed: false };
}

/** Which of the brand's banned words and phrases a variant uses (whole words, any case). */
export function bannedIn(variant, banned) {
    const text = [variant.headline, variant.body, variant.cta, ...(variant.hashtags || [])].join('\n').toLowerCase();
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return (banned || []).filter((w) => w && new RegExp(`(^|[^\\p{L}\\p{N}])${esc(w.toLowerCase())}($|[^\\p{L}\\p{N}])`, 'u').test(text));
}

/**
 * Keeps the variants that respect the banned list. If at least one does, only those are returned. If none does, all are returned and
 * each says which words it used, so the person decides, and nothing is silently thrown away.
 */
export function respectBanned(variants, banned) {
    if (!banned || !banned.length) return { variants, filtered: 0 };
    const checked = variants.map((v) => ({ v, hits: bannedIn(v, banned) }));
    const clean = checked.filter((c) => !c.hits.length);
    if (clean.length) return { variants: clean.map((c) => c.v), filtered: checked.length - clean.length };
    return { variants: checked.map((c) => ({ ...c.v, warnings: [`Uses a word your brand voice bans: ${c.hits.join(', ')}`] })), filtered: 0 };
}

// --- the call ---

/**
 * input = { brief, language, tone, brand, format, variants, quality, orgId, holding? }.
 * Returns { variants, model, language, latencyMs, parsed, filtered }. Throws DraftError when no model could answer.
 */
export async function draftCampaign(env, input) {
    const language = LANGUAGES[input.language] ? input.language : 'en';
    const quality = QUALITIES.includes(input.quality) ? input.quality : 'standard';
    const variants = Math.min(MAX_VARIANTS, Math.max(1, Number(input.variants) || 3));
    const holding = !!input.holding || input.format === 'holding';
    const brand = cleanBrand({ ...cleanBrand(input.brand), tone: clip(input.tone, 120) || cleanBrand(input.brand).tone });
    const messages = [
        { role: 'system', content: systemPrompt({ language, brand, holding }) },
        { role: 'user', content: userPrompt({ brief: clip(input.brief, MAX_BRIEF) || String(input.brief || '').slice(0, MAX_BRIEF), format: input.format, variants, seed: Math.random().toString(36).slice(2, 8), holding }) },
    ];
    const params = { messages, max_tokens: 1200, temperature: temperatureFor(brand.tone, holding) };

    const t0 = Date.now();
    let reply = null, used = null;
    for (const model of draftCandidates(env, language, quality)) {
        if (retired.has(model)) continue;
        try {
            reply = (await runAIDetailed(env, model, params, 0, { task: 'draft', orgId: input.orgId })).result;
            used = model;
            break;
        } catch (e) {
            if (isGone(e)) retired.add(model);
            console.warn('draft model failed', model, String((e && e.message) || e).slice(0, 160));
        }
    }
    if (used === null) throw new DraftError('The drafting service is not available right now. Please try again in a moment.');

    const parsed = parseVariants(replyText(reply), variants);
    const kept = respectBanned(parsed.variants, brand.bannedWords);
    return { variants: kept.variants, model: used, language, latencyMs: Date.now() - t0, parsed: parsed.parsed, filtered: kept.filtered };
}
