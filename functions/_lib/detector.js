// Image authenticity checks. Two kinds of evidence, never merged into a false certainty:
//   1. an AI visual review by two Workers AI vision models (Qwen 3.8 27B and DeepSeek V4.1 Flash, asked together; see vision-models.js).
//      It reads what the picture looks like. It is NOT a forensic detector and has rated AI-generated images as authentic, so it is
//      shown as an opinion and never as proof;
//   2. provenance metadata found in the file itself (C2PA Content Credentials, EXIF, IPTC "AI generated" markers).
// Neither proves an image is authentic. A clean result only means "no strong signals found".
import { MODEL_READABLE } from './imagetype.js';
import { forensicReview, publicForensic, solid, verdictScore } from './forensic.js';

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

/**
 * The visual review for /api/detect: the forensic review of every vision model (see forensic.js). Returns the fields the verdict rules
 * use ({ ai: 0..1 from the verdict, indicators: only strong findings that name a region, reasoning, models, failedModels, disagreement })
 * plus the whole forensic result for the screen ({ forensic }). A high score still needs two named signs to become "likely_ai".
 */
export async function runVisualReview(env, base64, mimeType, ctx = {}) {
    const mime = MODEL_READABLE.includes(String(mimeType).toLowerCase()) ? String(mimeType).toLowerCase() : 'image/jpeg';
    const f = await forensicReview(env, `data:${mime};base64,${base64}`, ctx);
    const seen = new Set();
    const indicators = solid(f.findings).map((x) => clip(`${x.observation} (${x.region})`, 160)).filter((t) => { const k = t.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 5);
    const pub = publicForensic(f); // what leaves the server carries no model id: see publicForensic
    return { ai: verdictScore(f.verdict) ?? 0.5, indicators, reasoning: clip(f.evidence, 600), models: pub.models, failedModels: pub.failed.map((x) => x.model), disagreement: f.disagreement, forensic: pub };
}
