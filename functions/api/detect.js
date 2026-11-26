import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { track } from '../_lib/metrics.js';
import { emit } from '../_lib/webhooks.js';
import { MAX_IMAGE_BYTES, MAX_REVIEW_BYTES, MODEL_READABLE, SNIFF_HEAD_BYTES, SNIFF_TAIL_BYTES, runVisualReview, sniffProvenance, verdictFor } from '../_lib/detector.js';
import { sniffImageMime } from '../_lib/imagetype.js';

const PER_ORG_PER_HOUR = 30;
const PER_ORG_PER_DAY = 150; // protects the shared AI allowance

const LIMITATIONS = 'The AI visual review is a general-purpose model giving an opinion from how the picture looks. It cannot see the traces forensic detectors use, new image generators and edits can fool it in both directions, and it has rated AI-generated images as authentic. A clean result is not proof an image is real. Verify the source before relying on it.';

// POST /api/detect   multipart/form-data:
//   file    the ORIGINAL upload; read for provenance metadata (C2PA, IPTC, EXIF), never re-encoded
//   review  optional downscaled JPEG copy that is sent to the vision model
// Switched off in production since November 2026: the AI reviewers gave false results (AI-made images rated authentic and the reverse).
// The code is kept; set the variable IMAGE_CHECK to "on" only after a benchmark on real and AI-made images shows it is reliable.
export const imageCheckEnabled = (env) => String(env.IMAGE_CHECK || '').toLowerCase() === 'on';

export async function onRequestPost({ request, env, data, waitUntil }) {
    if (!imageCheckEnabled(env)) return json({ error: 'The image authenticity check has been switched off because it gave unreliable results. Check the source of an image instead: who first published it, and whether trusted outlets carry it.', code: 'feature_disabled' }, 410);
    const orgId = data.auth.org.id;
    let form;
    try { form = await request.formData(); } catch { return json({ error: 'Send the image as multipart form data.' }, 400); }
    const file = form.get('file');
    if (!file || typeof file === 'string') return json({ error: 'Attach an image in the "file" field.' }, 400);
    if (file.size > MAX_IMAGE_BYTES) return json({ error: `That image is too large (limit ${MAX_IMAGE_BYTES / 1048576} MB).` }, 413);
    if (file.size < 1) return json({ error: 'That file is empty.' }, 400);
    // Any image is accepted. What counts is what the file is, not what the browser called it: a declared image type is taken as given,
    // and a file with no or a wrong type is accepted when its first bytes are an image (HEIC, TIFF, BMP, SVG, RAW-less phone exports...).
    const original = new Uint8Array(await file.arrayBuffer());
    const sniffedType = sniffImageMime(original);
    const declaredImage = String(file.type || '').toLowerCase().startsWith('image/');
    if (!declaredImage && !sniffedType) return json({ error: 'That file is not an image.' }, 415);
    const fileType = sniffedType || String(file.type).toLowerCase();
    let review = form.get('review');
    if (typeof review === 'string') review = null;

    if (!(await allowAttempt(env, `detect-h:${orgId}`, PER_ORG_PER_HOUR, 3600)) || !(await allowAttempt(env, `detect-d:${orgId}`, PER_ORG_PER_DAY, 86400))) {
        return json({ error: 'Check limit reached for your organisation. Try again later.' }, 429);
    }
    const quota = await consume(env, data.auth, 'detect');
    if (!quota.ok) return limitResponse(quota, 'detect');

    // Provenance markers sit at the start of the file (and for some formats at the end), so a very large file is searched at both ends.
    const forMarkers = original.length <= SNIFF_HEAD_BYTES + SNIFF_TAIL_BYTES ? original
        : (() => { const b = new Uint8Array(SNIFF_HEAD_BYTES + SNIFF_TAIL_BYTES); b.set(original.subarray(0, SNIFF_HEAD_BYTES)); b.set(original.subarray(original.length - SNIFF_TAIL_BYTES), SNIFF_HEAD_BYTES); return b; })();
    const provenance = sniffProvenance(forMarkers);

    // The picture the models look at: the smaller copy the browser made, or (for callers that sent only the file) the file itself when it is
    // small enough and in a format the models read. An oversize copy is not an error: the check carries on with what it can use.
    let reviewBytes = null, reviewMime = null, reviewNote = null;
    if (review && review.size <= MAX_REVIEW_BYTES) { reviewBytes = new Uint8Array(await review.arrayBuffer()); reviewMime = review.type || sniffImageMime(reviewBytes); }
    else if (review) reviewNote = 'The review copy was too large to use.';
    if (!reviewBytes && MODEL_READABLE.includes(fileType) && original.length <= MAX_REVIEW_BYTES) { reviewBytes = original; reviewMime = fileType; }

    let result = { ai: null, indicators: [], reasoning: '' };
    let reviewError = null;
    if (!env.AI) reviewError = 'Workers AI is not bound, so only the file metadata was checked.';
    else if (!reviewBytes) reviewError = `${reviewNote ? reviewNote + ' ' : ''}${MODEL_READABLE.includes(fileType) ? 'No usable review copy of the image was provided' : `The AI models cannot read ${fileType.replace('image/', '').toUpperCase()} files directly`}, so only the file metadata was checked.`;
    else {
        try {
            let bin = ''; for (let i = 0; i < reviewBytes.length; i += 0x8000) bin += String.fromCharCode(...reviewBytes.subarray(i, i + 0x8000));
            result = await runVisualReview(env, btoa(bin), reviewMime, { orgId });
        } catch (e) {
            console.error('visual review failed', e && e.message);
            reviewError = 'The AI visual review could not be completed. The file metadata was still checked.';
        }
    }

    const verdict = verdictFor({ ai: result.ai, indicators: result.indicators }, provenance);
    track(env, 'image_check', [verdict], [file.size], orgId);
    // Webhook subscribers hear about pictures that are (or are declared to be) AI-made. Only the verdict and file facts are sent, never the image.
    if (verdict === 'likely_ai' || verdict === 'declared_ai') await emit(env, orgId, 'ai_detected', { verdict, aiLikelihood: result.ai, indicators: result.indicators, generator: (provenance && provenance.generator) || null, fileType, fileSize: file.size }, { waitUntil });

    return json({
        verdict, reviewError, limitations: LIMITATIONS,
        review: { aiLikelihood: result.ai, indicators: result.indicators, reasoning: result.reasoning, models: result.models || [], modelsFailed: result.failedModels || [], modelsDisagree: !!result.disagreement, forensic: result.forensic || null },
        provenance,
    }, 200, { 'Cache-Control': 'no-store' });
}
