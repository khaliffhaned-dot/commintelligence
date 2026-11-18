// Image authenticity checks. Two kinds of evidence, never merged into a false certainty:
//   1. an AI visual review by the Workers AI vision model (Llama). It reads what the picture looks like. It is NOT a forensic
//      detector and has rated AI-generated images as authentic, so it is shown as an opinion and never as proof;
//   2. provenance metadata found in the file itself (C2PA Content Credentials, EXIF, IPTC "AI generated" markers).
// Neither proves an image is authentic. A clean result only means "no strong signals found".
import { runAI } from './airun.js';
import { extractJson } from './intel.js';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_REVIEW_BYTES = 3 * 1024 * 1024; // the downscaled copy sent to the vision model
export const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
const VISION_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';

/** Scores -> a cautious verdict. Thresholds are deliberately conservative about claiming "no signals". */
// The vision model is a general-purpose chat model, not a forensic detector, and it gets real photos and AI images wrong in both
// directions. So a visual score alone is never allowed to settle the question:
//   - "likely_ai" needs a very high score AND at least two specific visible signs the model could name;
//   - "no_strong_signals" needs a low score AND camera or Content Credentials metadata in the file;
//   - a low score on a file with no such metadata (screenshots, re-shared images) stays "unverified".
// Only the file itself can declare AI (IPTC marker or a generator named in a metadata field).
export function verdictFor({ ai, indicators = [] }, provenance) {
    if (provenance && (provenance.aiDeclared || provenance.generator)) return 'declared_ai';
    if (ai === null || ai === undefined) return 'not_checked';
    if (ai >= 0.9 && indicators.length >= 2) return 'likely_ai';
    if (ai >= 0.3) return 'inconclusive';
    return provenance && (provenance.camera || provenance.c2pa) ? 'no_strong_signals' : 'unverified';
}

/** Looks for provenance markers in the raw bytes. Detection by marker only: signatures are NOT cryptographically verified. */
export function sniffProvenance(bytes) {
    const text = new TextDecoder('latin1').decode(bytes);
    const has = (s) => text.includes(s);
    const c2pa = has('c2pa') && (has('jumb') || has('JUMBF') || has('contentauth'));
    // IPTC DigitalSourceType values that declare generative AI involvement.
    const aiDeclared = has('trainedAlgorithmicMedia') || has('compositeWithTrainedAlgorithmicMedia') || has('algorithmicMedia');
    const exif = has('Exif\0\0') || has('eXIf') || /<exif:|<tiff:Make|<tiff:Model/.test(text);
    const camera = /<tiff:Make>|<tiff:Model>/.test(text) || /\x00(Canon|NIKON|SONY|Apple|SAMSUNG|FUJIFILM|Panasonic|OLYMPUS|Google)\x00/.test(text);
    // Common generator names written into software/metadata fields.
    // Only when the name sits in a metadata field (XMP / PNG text such as Software or CreatorTool). A bare search of the whole file
    // matched short names like "Flux" inside ordinary image bytes and reported generators that were never there.
    const generator = (text.match(/(?:Software|CreatorTool|Producer|Generator|Credit|Source)[^\x01-\x08\x0e-\x1f]{0,60}?\b(Midjourney|DALL[-·\s]?E|Stable Diffusion|Adobe Firefly|Imagen|Flux|Leonardo\.?Ai|Ideogram|Seedream|ChatGPT|GPT-4o|OpenAI)\b/) || [])[1] || null;
    return { c2pa, aiDeclared, exif, camera, generator };
}

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Asks the vision model for a cautious visual review. Returns { ai: 0..1, indicators: string[], reasoning: string }. */
export async function runVisualReview(env, base64, mimeType) {
    const mime = /^image\/(png|jpe?g|webp|gif)$/i.test(String(mimeType)) ? mimeType : 'image/jpeg';
    const prompt = `Review this image for visible signs that it was AI-generated or manipulated: unnatural skin or hair, distorted hands or text, inconsistent lighting or shadows, warped backgrounds, repeated patterns, over-smooth textures.
Be honest about uncertainty: you cannot see file data and modern generators are very realistic, so use 50 when you cannot tell.
Return a single valid JSON object with:
1. "aiLikelihood": integer 0 to 100 (how likely the image is AI-generated or manipulated; 50 = cannot tell).
2. "indicators": array of up to 5 short strings, each a specific visible sign you noticed (empty array if none).
3. "reasoning": one short paragraph.`;
    const messages = [
        { role: 'system', content: 'You are a careful image reviewer. Reply with a single valid JSON object only: no markdown, no commentary.' },
        { role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: `data:${mime};base64,${base64}` } }] },
    ];
    let raw = await runAI(env, env.AI_VISION_MODEL || VISION_MODEL, { messages, max_tokens: 700 });
    const parsed = raw && typeof raw === 'object' ? raw : extractJson(String(raw || ''));
    const score = Number(parsed.aiLikelihood ?? parsed.ai_likelihood ?? parsed.score);
    if (!Number.isFinite(score)) throw new Error('The AI review did not return a score.');
    const indicators = (Array.isArray(parsed.indicators) ? parsed.indicators : []).map((s) => clip(s, 160)).filter(Boolean).slice(0, 5);
    return { ai: Math.min(1, Math.max(0, score / 100)), indicators, reasoning: clip(parsed.reasoning, 600) };
}
