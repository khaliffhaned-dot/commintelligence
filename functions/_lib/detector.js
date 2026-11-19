// Image authenticity checks. Two kinds of evidence, never merged into a false certainty:
//   1. an AI visual review by two Workers AI vision models (Qwen 3.8 27B and DeepSeek V4.1 Flash, asked together; see vision-models.js).
//      It reads what the picture looks like. It is NOT a forensic detector and has rated AI-generated images as authentic, so it is
//      shown as an opinion and never as proof;
//   2. provenance metadata found in the file itself (C2PA Content Credentials, EXIF, IPTC "AI generated" markers).
// Neither proves an image is authentic. A clean result only means "no strong signals found".
import { askModels } from './vision-models.js';
import { MODEL_READABLE } from './imagetype.js';
import { CHECKLIST } from './forensic.js';

export const MAX_IMAGE_BYTES = 25 * 1024 * 1024; // any image up to this size is checked (its metadata is always read)
export const MAX_REVIEW_BYTES = 3 * 1024 * 1024; // the downscaled copy sent to the vision models
export { MODEL_READABLE };
/** How much of a large file is searched for provenance markers: the start (where metadata normally sits) and the end (where some formats put it). */
export const SNIFF_HEAD_BYTES = 4 * 1024 * 1024;
export const SNIFF_TAIL_BYTES = 1024 * 1024;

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

export const DISAGREEMENT_POINTS = 35; // when the models' scores are this far apart (of 100) they are said to disagree

/**
 * Asks both vision models for a cautious visual review and combines them: the score is their average, the signs they named are pooled,
 * and a wide gap between the highest and lowest score is reported. If only one model answers, its answer is used and the result says so.
 * Returns { ai: 0..1, indicators, reasoning, models, failedModels, disagreement }.
 */
export async function runVisualReview(env, base64, mimeType, ctx = {}) {
    const mime = MODEL_READABLE.includes(String(mimeType).toLowerCase()) ? String(mimeType).toLowerCase() : 'image/jpeg';
    const prompt = `Review this image for visible signs that it was AI-generated or manipulated. Examine all of these, and name what you see and where:
${CHECKLIST}

Be honest about uncertainty: you cannot see file data and modern generators are very realistic, so use 50 when you cannot tell. "Looks natural" is not a finding, and neither is a vague feeling that it looks AI.
Return a single valid JSON object with:
1. "aiLikelihood": integer 0 to 100 (how likely the image is AI-generated or manipulated; 50 = cannot tell).
2. "indicators": array of up to 5 short strings, each a specific visible sign with where it is (empty array if none).
3. "reasoning": one short paragraph.`;
    const { answers, failed } = await askModels(env, {
        system: 'You are a careful image reviewer. Reply with a single valid JSON object only: no markdown, no commentary.',
        prompt, image: `data:${mime};base64,${base64}`, task: 'vision.ai_detect', orgId: ctx.orgId, maxTokens: 1800, expectJson: true,
    });
    const reviews = answers.map((a) => {
        const p = a.json || {};
        const score = Number(p.aiLikelihood ?? p.ai_likelihood ?? p.score);
        return Number.isFinite(score) ? { model: a.model, score: Math.min(100, Math.max(0, score)), indicators: Array.isArray(p.indicators) ? p.indicators : [], reasoning: p.reasoning } : null;
    }).filter(Boolean);
    if (!reviews.length) throw new Error('The AI review did not return a score.');
    const average = reviews.reduce((s, r) => s + r.score, 0) / reviews.length;
    const spread = Math.max(...reviews.map((r) => r.score)) - Math.min(...reviews.map((r) => r.score));
    const seen = new Set();
    const indicators = reviews.flatMap((r) => r.indicators).map((s) => clip(s, 160)).filter((s) => { const k = s.toLowerCase(); if (!s || seen.has(k)) return false; seen.add(k); return true; }).slice(0, 5);
    const reasoning = reviews.length > 1 ? reviews.map((r) => clip(r.reasoning, 280)).filter(Boolean).join(' ') : clip(reviews[0].reasoning, 600);
    return {
        ai: average / 100, indicators, reasoning: clip(reasoning, 600),
        models: reviews.map((r) => r.model), failedModels: [...failed.map((f) => f.model), ...answers.filter((a) => !reviews.some((r) => r.model === a.model)).map((a) => a.model)],
        disagreement: reviews.length > 1 && spread >= DISAGREEMENT_POINTS,
    };
}
