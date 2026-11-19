// The image-analysis models. Every image module asks BOTH of these, in parallel, and says which ones answered:
//   Qwen 3.8 27B   @cf/qwen/qwen3.8-27b      (vision, reasoning)
//   GLM-5.3 Flash  @cf/zai-org/glm-5.3-flash (vision, reasoning). Cloudflare lists a planned deprecation of 11/20/2026 for it.
// If one model fails (including GLM once it is retired) the other still answers and the result says so; only when both fail is it an error.
// To point a slot at another model without a deploy of code, set AI_VISION_MODEL_A or AI_VISION_MODEL_B.
import { runAIDetailed } from './airun.js';
import { extractJson } from './intel.js';
import { isPublicHost } from './site.js';
import { sniffImageMime } from './imagetype.js';

export const VISION_MODEL_A = '@cf/qwen/qwen3.8-27b';
export const VISION_MODEL_B = '@cf/zai-org/glm-5.3-flash';
export const visionModels = (env) => [env.AI_VISION_MODEL_A || VISION_MODEL_A, env.AI_VISION_MODEL_B || VISION_MODEL_B];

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
 * Asks both models the same thing about one image, at the same time.
 * Returns { answers: [{ model, text, json }], failed: [{ model, error }] }. Throws only when no model answered.
 * `image` is a data URI from loadImage. Provider error text is kept out of the result (it can carry request details).
 */
export async function askBoth(env, { system, prompt, image, task, orgId, maxTokens = 2000, expectJson = false }) {
    if (!env.AI) throw new Error('Workers AI binding (AI) is missing');
    const messages = [
        ...(system ? [{ role: 'system', content: system }] : []),
        { role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: image } }] },
    ];
    const models = [...new Set(visionModels(env))];
    const settled = await Promise.allSettled(models.map((model) => runAIDetailed(env, model, { messages, max_tokens: maxTokens, temperature: 0.2 }, 600, { task, orgId })));
    const answers = [], failed = [];
    settled.forEach((s, i) => {
        if (s.status === 'fulfilled') {
            const text = textOf(s.value.result).trim();
            const json = expectJson ? jsonOf(s.value.result) : null;
            if (text || json) answers.push({ model: models[i], text, json });
            else failed.push({ model: models[i], error: 'empty answer' });
        } else {
            console.error('vision model failed', models[i], String((s.reason && s.reason.message) || s.reason).slice(0, 200));
            failed.push({ model: models[i], error: 'unavailable' });
        }
    });
    if (!answers.length) throw new Error('Neither vision model could analyse the image.');
    return { answers, failed };
}

