import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { track } from '../_lib/metrics.js';
import { ALLOWED_TYPES, MAX_IMAGE_BYTES, detectorConfigured, runDetector, sniffProvenance, verdictFor } from '../_lib/detector.js';

const PER_ORG_PER_HOUR = 30;
const PER_ORG_PER_DAY = 150; // keeps one organisation from using up the shared detector allowance

const LIMITATIONS = 'No detector is perfectly accurate. New image generators, heavy compression and edits can fool it in both directions, and a clean result is not proof an image is authentic. Treat this as one input to your own judgement.';

// POST /api/detect   multipart/form-data with a `file` field (the ORIGINAL file: re-encoding destroys the traces detectors read)
// GET  /api/detect   -> this organisation's recent checks
export async function onRequestPost({ request, env, data }) {
    const orgId = data.auth.org.id;
    let form;
    try { form = await request.formData(); } catch { return json({ error: 'Send the image as multipart form data.' }, 400); }
    const file = form.get('file');
    if (!file || typeof file === 'string') return json({ error: 'Attach an image in the "file" field.' }, 400);
    if (!ALLOWED_TYPES.includes(file.type)) return json({ error: 'Unsupported file type. Use JPEG, PNG, WebP, GIF or AVIF.' }, 415);
    if (file.size > MAX_IMAGE_BYTES) return json({ error: `That image is too large (limit ${MAX_IMAGE_BYTES / 1048576} MB).` }, 413);
    if (file.size < 1) return json({ error: 'That file is empty.' }, 400);

    if (!(await allowAttempt(env, `detect-h:${orgId}`, PER_ORG_PER_HOUR, 3600)) || !(await allowAttempt(env, `detect-d:${orgId}`, PER_ORG_PER_DAY, 86400))) {
        return json({ error: 'Check limit reached for your organisation. Try again later.' }, 429);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const provenance = sniffProvenance(bytes);
    const configured = detectorConfigured(env);

    let result = { provider: null, models: [], ai: null, deepfake: null, generators: [] };
    let detectorError = null;
    if (configured) {
        try { result = await runDetector(env, new Blob([bytes], { type: file.type }), 'upload'); }
        catch (e) { detectorError = e.message; console.error('detector failed', e.type, e.code); }
    }

    const verdict = verdictFor({ ai: result.ai, deepfake: result.deepfake }, provenance);
    const id = crypto.randomUUID();
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare(
        'INSERT INTO detections (id, org_id, user_id, provider, file_sha256, file_bytes, ai_score, deepfake_score, verdict, c2pa, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    ).bind(id, orgId, data.auth.user.id, result.provider, await hashBytes(bytes),
        bytes.length, result.ai, result.deepfake, verdict, provenance.c2pa ? 1 : 0, now).run();
    track(env, 'image_check', [verdict, configured ? 'detector' : 'metadata_only'], [bytes.length], orgId);

    return json({
        id, configured, detectorError, verdict, limitations: LIMITATIONS,
        scores: { aiGenerated: result.ai, deepfake: result.deepfake, models: result.models, topGenerators: result.generators },
        provenance,
    }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestGet({ env, data }) {
    const { results } = await env.DB.prepare(
        'SELECT id, provider, file_bytes AS fileBytes, ai_score AS aiScore, deepfake_score AS deepfakeScore, verdict, c2pa, created_at AS createdAt FROM detections WHERE org_id = ? ORDER BY created_at DESC LIMIT 20',
    ).bind(data.auth.org.id).all();
    return json({ checks: results, configured: detectorConfigured(env) }, 200, { 'Cache-Control': 'no-store' });
}

/** SHA-256 of the raw bytes as hex (the shared sha256 helper hashes text, not bytes). */
async function hashBytes(bytes) {
    const buf = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
