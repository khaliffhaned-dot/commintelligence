// The image-analysis models. Every image module asks ALL of these, in parallel, and says which ones answered:
//   Qwen 3.8 27B            @cf/qwen/qwen3.8-27b                    (vision, reasoning)
//   DeepSeek V4.1 Flash     @cf/deepseek-ai/deepseek-v4.1-flash-1017 (vision, reasoning; paid plan, 20 requests a minute by default)
// GLM-5.3 Flash was retired by Cloudflare on 2026-11-20 (HTTP 410, code 5028) and is no longer asked; AI_VISION_MODEL_C can add a third model.
// A model that fails still leaves the others answering and the result says so; only when all fail is it an error. A model Cloudflare says
// is gone (410 / 5028) is remembered for the life of the isolate and not asked again, so a retired model costs nothing.
// To point a slot at another model without a code change, set AI_VISION_MODEL_A or _B (and _C for a third).
import { runAIDetailed } from './airun.js';
import { extractJson } from './intel.js';
import { isPublicHost } from './site.js';
import { sniffImageMime } from './imagetype.js';

export const VISION_MODEL_A = '@cf/qwen/qwen3.8-27b';
export const VISION_MODEL_B = '@cf/deepseek-ai/deepseek-v4.1-flash-1017';
export const visionModels = (env) => [env.AI_VISION_MODEL_A || VISION_MODEL_A, env.AI_VISION_MODEL_B || VISION_MODEL_B, ...(env.AI_VISION_MODEL_C ? [env.AI_VISION_MODEL_C] : [])];

// Extra request settings a model understands. DeepSeek reasons at 'high' by default, which is slow for a look at one picture.
const MODEL_PARAMS = { [VISION_MODEL_B]: { reasoning_effort: 'low' } };

const retired = new Set(); // models Cloudflare has said are gone, for the life of this isolate
const isGone = (e) => /\b(410|5028)\b|\bgone\b|deprecat|retired/i.test(String((e && e.message) || e));
export const resetRetiredModels = () => retired.clear();

export const MAX_LOAD_BYTES = 25 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10000;
const MAX_REDIRECTS = 3;

export class ImageError extends Error {
    constructor(message, status = 400) { super(message); this.name = 'ImageError'; this.status = status; }
}

const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };

/**
 * Turns whatever the caller gave (a data: URI of any image type, or the address of an image) into { dataUri, mime, bytes }.
 * Addresses are fetched here, safely: public hosts only, no credentials, redirects checked one by one, a size cap, and the content must
 * really be an image (judged by its bytes, not by what the server claims). Models then receive the picture itself, never an address.
 */
export async function loadImage(input, { fetchFn = fetch, maxBytes = MAX_LOAD_BYTES } = {}) {
    const raw = String(input || '').trim();
    if (!raw) throw new ImageError('Missing image.');
    if (/^data:/i.test(raw)) {
        const m = /^data:([^;,]*)((?:;[^;,]*)*),(.*)$/is.exec(raw);
        if (!m || !/;base64/i.test(m[2])) throw new ImageError('Send the image as a base64 data URI (data:image/...;base64,...).');
        if (m[3].length * 0.75 > maxBytes) throw new ImageError(`That image is too large (limit ${Math.round(maxBytes / 1048576)} MB).`, 413);
        let bytes;
        try { const bin = atob(m[3].replace(/\s+/g, '')); bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0)); } catch { throw new ImageError('The image data is not valid base64.'); }
        const mime = sniffImageMime(bytes);
        if (!mime) throw new ImageError('That data is not an image.', 415);
        return { dataUri: `data:${mime};base64,${b64(bytes)}`, mime, bytes };
    }

    let url;
    try { url = new URL(raw); } catch { throw new ImageError('The image must be a web address (https://...) or a base64 data URI.'); }
    for (let hop = 0; ; hop++) {
        if (!/^https?:$/.test(url.protocol) || url.username || url.password || (url.port && !['80', '443'].includes(url.port)) || !isPublicHost(url.hostname)) {
            throw new ImageError('That image address is not allowed. Use a public web address.');
        }
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS);
        let res;
        try { res = await fetchFn(url.href, { redirect: 'manual', signal: ac.signal, headers: { Accept: 'image/*,*/*;q=0.5', 'User-Agent': 'PRVAIL-ImageFetch/1' } }); }
        catch { throw new ImageError('The image could not be downloaded.', 502); }
        finally { clearTimeout(timer); }
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
            if (hop >= MAX_REDIRECTS) throw new ImageError('The image address redirects too many times.', 502);
            try { url = new URL(res.headers.get('location'), url); } catch { throw new ImageError('The image address redirects somewhere invalid.', 502); }
            continue;
        }
        if (!res.ok) throw new ImageError(`The image could not be downloaded (the site answered ${res.status}).`, 502);
        const declared = Number(res.headers.get('content-length') || 0);
        if (declared > maxBytes) throw new ImageError(`That image is too large (limit ${Math.round(maxBytes / 1048576)} MB).`, 413);
        const reader = res.body && res.body.getReader ? res.body.getReader() : null;
        const chunks = []; let total = 0;
        if (reader) {
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                total += value.length;
                if (total > maxBytes) { try { await reader.cancel(); } catch { /* ignore */ } throw new ImageError(`That image is too large (limit ${Math.round(maxBytes / 1048576)} MB).`, 413); }
                chunks.push(value);
            }
        } else { const buf = new Uint8Array(await res.arrayBuffer()); total = buf.length; chunks.push(buf); if (total > maxBytes) throw new ImageError('That image is too large.', 413); }
        const bytes = new Uint8Array(total); let o = 0; for (const c of chunks) { bytes.set(c, o); o += c.length; }
        const mime = sniffImageMime(bytes);
        if (!mime) throw new ImageError('That address does not point to an image.', 415);
        return { dataUri: `data:${mime};base64,${b64(bytes)}`, mime, bytes };
    }
}

/** The text a chat model replied with, whatever shape its answer came back in. */
export function textOf(result) {
    if (result == null) return '';
    if (typeof result === 'string') return result;
    const c = result.choices && result.choices[0] && result.choices[0].message && result.choices[0].message.content;
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) return c.map((p) => (p && p.text) || '').join('');
    // A reasoning model can spend its whole budget thinking and leave the answer empty (content: null). Its thinking often ends with the
    // answer, so the reasoning text is read as a last resort instead of calling the reply empty.
    const msg = result.choices && result.choices[0] && result.choices[0].message;
    const thought = msg && (msg.reasoning || msg.reasoning_content);
    if (typeof thought === 'string' && thought.trim() && (c === null || c === '' || c === undefined)) return thought;
    if (typeof result.response === 'string') return result.response;
    if (result.response && typeof result.response === 'object') return JSON.stringify(result.response);
    if (typeof result.result === 'string') return result.result;
    return typeof result === 'object' ? JSON.stringify(result) : String(result);
}

/** The JSON object in a reply (already parsed, or inside text), or null. */
export function jsonOf(result) {
    if (result && typeof result === 'object' && !Array.isArray(result) && !result.choices && !('response' in result)) return result;
    const inner = result && typeof result === 'object' && result.response && typeof result.response === 'object' ? result.response : null;
    if (inner && !Array.isArray(inner)) return inner;
    try { const v = extractJson(textOf(result)); return v && typeof v === 'object' ? v : null; } catch { return null; }
}

/**
 * Asks every model the same thing about one image, at the same time.
 * Returns { answers: [{ model, text, json }], failed: [{ model, error }] }. Throws only when no model answered. A retired model is skipped.
 * `image` is a data URI from loadImage. Provider error text is kept out of the result (it can carry request details).
 */
export async function askModels(env, { system, prompt, image, task, orgId, maxTokens = 2000, expectJson = false, only = null, timeoutMs = 0, list = null }) {
    if (!env.AI) throw new Error('Workers AI binding (AI) is missing');
    const messages = [
        ...(system ? [{ role: 'system', content: system }] : []),
        { role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: image } }] },
    ];
    const all = [...new Set(list || visionModels(env))].filter((m) => !only || only.includes(m)); // `list` asks these models instead of the reviewers
    const models = all.filter((m) => !retired.has(m));
    const withLimit = (p) => (timeoutMs > 0 ? Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), timeoutMs))]) : p);
    const settled = await Promise.allSettled(models.map((model) => withLimit(runAIDetailed(env, model, { messages, max_tokens: maxTokens, temperature: 0.2, ...(MODEL_PARAMS[model] || {}) }, 600, { task, orgId }))));
    const answers = [], failed = all.filter((m) => retired.has(m)).map((model) => ({ model, error: 'retired' }));
    settled.forEach((s, i) => {
        if (s.status === 'fulfilled') {
            const text = textOf(s.value.result).trim();
            const json = expectJson ? jsonOf(s.value.result) : null;
            if (text || json) answers.push({ model: models[i], text, json });
            else { const m0 = s.value.result && s.value.result.choices && s.value.result.choices[0] && s.value.result.choices[0].message; failed.push({ model: models[i], error: 'empty answer', code: m0 && m0.refusal ? 'declined' : 'empty' }); }
        } else {
            console.error('vision model failed', models[i], String((s.reason && s.reason.message) || s.reason).slice(0, 200));
            if (isGone(s.reason)) retired.add(models[i]);
            failed.push({ model: models[i], error: isGone(s.reason) ? 'retired' : 'unavailable', code: ((String((s.reason && s.reason.message) || '').match(new RegExp(String.fromCharCode(92)+"b"+String.fromCharCode(92)+"d{4}"+String.fromCharCode(92)+"b")) || [])[0]) || (/timeout/i.test(String((s.reason && s.reason.message) || '')) ? 'timeout' : undefined) });
        }
    });
    if (!answers.length) throw new Error('No vision model could analyse the image.');
    return { answers, failed };
}

// ---- JSON answers for the generic image-analysis screen (/api/ai with an image) ----

const caution = (v) => (/high|risk|unsafe/i.test(String(v)) ? 2 : /safe/i.test(String(v)) ? 0 : 1);
const SAFETY_LABELS = ['Safe', 'Neutral', 'High-Risk'];
const OBJECT_KEYS = ['identifiedObjects', 'identified_objects', 'objects'];
const SAFETY_KEYS = ['brandSafety', 'brand_safety'];

/**
 * One answer from several models' JSON replies to the same prompt. The first model's reply is the base. If the replies carry a list of
 * identified objects it becomes the union of all of them, and a brand-safety rating becomes the most cautious one given (a single
 * "High-Risk" is not averaged away). Everything else is the first model's.
 */
export function mergeVisionJson(list) {
    const out = { ...list[0] };
    const objectKey = OBJECT_KEYS.find((k) => list.some((j) => j && j[k] !== undefined));
    if (objectKey) {
        const seen = new Set(), merged = [];
        for (const j of list) {
            const raw = j && OBJECT_KEYS.map((k) => j[k]).find((v) => v !== undefined);
            const items = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
            for (const it of items) {
                const t = typeof it === 'object' && it ? String(it.name ?? it.label ?? '') : String(it);
                const key = t.trim().toLowerCase();
                if (key && !seen.has(key)) { seen.add(key); merged.push(t.trim()); }
            }
        }
        out[objectKey] = merged.slice(0, 30);
    }
    const safetyKey = SAFETY_KEYS.find((k) => list.some((j) => j && j[k] !== undefined));
    if (safetyKey) out[safetyKey] = SAFETY_LABELS[Math.max(...list.map((j) => (j && SAFETY_KEYS.some((k) => j[k] !== undefined) ? caution(SAFETY_KEYS.map((k) => j[k]).find((v) => v !== undefined)) : 0)))];
    mergeDetail(out, list, safetyKey);
    return out;
}

// ---- the richer fields of the image report (every one is optional: a key is only set when some model gave it) ----
const SEVERITIES = ['None', 'Low', 'Medium', 'High'];
const severityRank = (v) => Math.max(0, SEVERITIES.findIndex((s) => s.toLowerCase() === String(v ?? '').trim().toLowerCase()));
const CONFIDENCES = ['Low', 'Medium', 'High'];
const textOf1 = (it) => (typeof it === 'object' && it ? String(it.text ?? it.name ?? it.action ?? '') : String(it ?? '')).trim();
const arrayOf = (j, key) => { const v = j && j[key]; return Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\n|;/) : []; };

/** The union of the models' string lists, without repeats (compared in lower case), in the order first seen, at most `cap`. */
function pooled(list, key, cap) {
    const seen = new Set(), out = [];
    for (const j of list) for (const it of arrayOf(j, key)) { const t = textOf1(it), k = t.toLowerCase(); if (k && !seen.has(k)) { seen.add(k); out.push(t); } }
    return out.slice(0, cap);
}

/**
 * Merges the detail fields. Risk checks are matched by name and the most severe reading of each one wins (with that model's explanation), so a
 * single "High" is never averaged away, as with brand safety. Lists are pooled, the lowest confidence wins, and the reasoning comes from the model
 * that gave the most cautious brand-safety rating.
 */
function mergeDetail(out, list, safetyKey) {
    if (list.some((j) => j && (j.riskChecks !== undefined || j.risk_checks !== undefined))) {
        const byName = new Map();
        for (const j of list) {
            const raw = j && (j.riskChecks ?? j.risk_checks);
            for (const c of Array.isArray(raw) ? raw : []) {
                if (!c || typeof c !== 'object') continue;
                const name = String(c.check ?? c.checkName ?? c.name ?? '').trim(), key = name.toLowerCase();
                if (!key) continue;
                const sev = SEVERITIES[severityRank(c.severity)], had = byName.get(key);
                if (!had || severityRank(sev) > severityRank(had.severity)) byName.set(key, { check: had ? had.check : name, severity: sev, details: String(c.details ?? c.detail ?? '').trim() });
            }
        }
        delete out.risk_checks;
        out.riskChecks = [...byName.values()];
    }
    for (const [key, cap] of [['textInImage', 20], ['suitableFor', 6], ['avoidFor', 6], ['recommendedActions', 6]]) {
        if (list.some((j) => j && j[key] !== undefined)) out[key] = pooled(list, key, cap);
    }
    const levels = list.map((j) => j && String(j.confidence ?? '').trim().toLowerCase()).map((c) => CONFIDENCES.findIndex((x) => x.toLowerCase() === c)).filter((i) => i >= 0);
    if (levels.length) out.confidence = CONFIDENCES[Math.min(...levels)];
    const reasoned = list.map((j) => ({ j, c: j && safetyKey && j[safetyKey] !== undefined ? caution(j[safetyKey]) : -1 })).filter((x) => x.j && typeof x.j.brandSafetyReasoning === 'string' && x.j.brandSafetyReasoning.trim());
    if (reasoned.length) out.brandSafetyReasoning = reasoned.sort((a, b) => b.c - a.c)[0].j.brandSafetyReasoning.trim();
}

/**
 * Asks every vision model for a JSON answer and merges what came back. Throws only when no model gave usable JSON.
 * Returns { result, models (those that answered), failed (those that did not) }.
 */
export async function askVisionJson(env, { system, prompt, image, orgId, maxTokens = 3000 }) {
    const r = await askModels(env, { system, prompt, image, task: 'vision.query', orgId, maxTokens, expectJson: true, timeoutMs: 45000 });
    const usable = r.answers.map((a) => ({ model: a.model, json: a.json || (() => { try { return extractJson(a.text); } catch { return null; } })() })).filter((x) => x.json && typeof x.json === 'object');
    if (!usable.length) throw new Error('No vision model returned a usable answer.');
    const answered = new Set(usable.map((u) => u.model));
    return { result: mergeVisionJson(usable.map((u) => u.json)), models: usable.map((u) => u.model), failed: [...new Set([...r.failed.map((f) => f.model), ...r.answers.map((a) => a.model).filter((m) => !answered.has(m))])] };
}
