import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { track } from '../_lib/metrics.js';
import { emit } from '../_lib/webhooks.js';
import { ALLOWED_TYPES, MAX_IMAGE_BYTES, MAX_REVIEW_BYTES, runVisualReview, sniffProvenance, verdictFor } from '../_lib/detector.js';

const PER_ORG_PER_HOUR = 30;
const PER_ORG_PER_DAY = 150; // protects the shared AI allowance

const LIMITATIONS = 'The AI visual review is a general-purpose model giving an opinion from how the picture looks. It cannot see the traces forensic detectors use, new image generators and edits can fool it in both directions, and it has rated AI-generated images as authentic. A clean result is not proof an image is real. Verify the source before relying on it.';

// POST /api/detect   multipart/form-data:
//   file    the ORIGINAL upload; read for provenance metadata (C2PA, IPTC, EXIF), never re-encoded
//   review  optional downscaled JPEG copy that is sent to the vision model
export async function onRequestPost({ request, env, data, waitUntil }) {
    const orgId = data.auth.org.id;
    let form;
    try { form = await request.formData(); } catch { return json({ error: 'Send the image as multipart form data.' }, 400); }
    const file = form.get('file');
    if (!file || typeof file === 'string') return json({ error: 'Attach an image in the "file" field.' }, 400);
    if (!ALLOWED_TYPES.includes(file.type)) return json({ error: 'Unsupported file type. Use JPEG, PNG, WebP, GIF or AVIF.' }, 415);
    if (file.size > MAX_IMAGE_BYTES) return json({ error: `That image is too large (limit ${MAX_IMAGE_BYTES / 1048576} MB).` }, 413);
    if (file.size < 1) return json({ error: 'That file is empty.' }, 400);
    const review = form.get('review');
    if (review && typeof review !== 'string' && review.size > MAX_REVIEW_BYTES) return json({ error: 'The review copy of the image is too large.' }, 413);

    if (!(await allowAttempt(env, `detect-h:${orgId}`, PER_ORG_PER_HOUR, 3600)) || !(await allowAttempt(env, `detect-d:${orgId}`, PER_ORG_PER_DAY, 86400))) {
        return json({ error: 'Check limit reached for your organisation. Try again later.' }, 429);
    }
    const quota = await consume(env, data.auth, 'detect');
    if (!quota.ok) return limitResponse(quota, 'detect');

    const provenance = sniffProvenance(new Uint8Array(await file.arrayBuffer()));

    let result = { ai: null, indicators: [], reasoning: '' };
    let reviewError = null;
    if (!env.AI) reviewError = 'Workers AI is not bound, so only the file metadata was checked.';
    else if (!review || typeof review === 'string') reviewError = 'No review copy of the image was provided, so only the file metadata was checked.';
    else {
        try {
            const bytes = new Uint8Array(await review.arrayBuffer());
            let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            result = await runVisualReview(env, btoa(bin), review.type);
        } catch (e) {
            console.error('visual review failed', e && e.message);
            reviewError = 'The AI visual review could not be completed. The file metadata was still checked.';
        }
    }

    const verdict = verdictFor({ ai: result.ai, indicators: result.indicators }, provenance);
    track(env, 'image_check', [verdict], [file.size], orgId);
    // Webhook subscribers hear about pictures that are (or are declared to be) AI-made. Only the verdict and file facts are sent, never the image.
    if (verdict === 'likely_ai' || verdict === 'declared_ai') await emit(env, orgId, 'ai_detected', { verdict, aiLikelihood: result.ai, indicators: result.indicators, generator: (provenance && provenance.generator) || null, fileType: file.type, fileSize: file.size }, { waitUntil });

    return json({
        verdict, reviewError, limitations: LIMITATIONS,
        review: { aiLikelihood: result.ai, indicators: result.indicators, reasoning: result.reasoning },
        provenance,
    }, 200, { 'Cache-Control': 'no-store' });
}
