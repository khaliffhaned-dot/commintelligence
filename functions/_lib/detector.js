// Image authenticity checks. Two independent kinds of evidence, never merged into a false certainty:
//   1. a dedicated detector service (Sightengine) that scores how likely an image is AI-generated or a face deepfake;
//   2. provenance metadata found in the file itself (C2PA Content Credentials, EXIF, IPTC "AI generated" markers).
// Neither proves an image is authentic. A clean result only means "no strong signals found".

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // under Sightengine's 12 MB image limit
export const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];

export const detectorConfigured = (env) => !!(env.SIGHTENGINE_API_USER && env.SIGHTENGINE_API_SECRET);

/** Scores -> a cautious verdict. Thresholds are deliberately conservative about claiming "no signals". */
export function verdictFor({ ai, deepfake }, provenance) {
    if (provenance && provenance.aiDeclared) return 'declared_ai';
    if (ai === null && deepfake === null) return 'not_checked';
    if ((ai !== null && ai >= 0.8) || (deepfake !== null && deepfake >= 0.5)) return 'likely_ai';
    if ((ai !== null && ai >= 0.3) || (deepfake !== null && deepfake >= 0.25)) return 'inconclusive';
    return 'no_strong_signals';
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
    const generator = (text.match(/(Midjourney|DALL[-·\s]?E|Stable Diffusion|Adobe Firefly|Firefly|Imagen|Flux|Leonardo|Ideogram|Seedream|Gemini|ChatGPT|GPT-4o|OpenAI)/i) || [])[1] || null;
    return { c2pa, aiDeclared, exif, camera, generator };
}

/**
 * Calls Sightengine. Requests both models; if the plan does not include deepfake detection, retries with the AI-generated
 * model alone so the check still returns something useful.
 */
export async function runDetector(env, blob, filename) {
    const call = async (models) => {
        const form = new FormData();
        form.append('media', blob, filename || 'image');
        form.append('models', models);
        form.append('api_user', env.SIGHTENGINE_API_USER);
        form.append('api_secret', env.SIGHTENGINE_API_SECRET);
        const res = await fetch('https://api.sightengine.com/1.0/check.json', { method: 'POST', body: form });
        let body = null;
        try { body = await res.json(); } catch { /* handled below */ }
        return { res, body };
    };

    let { res, body } = await call('genai,deepfake');
    let models = ['genai', 'deepfake'];
    if (body && body.status === 'failure' && body.error && (body.error.type === 'plan_error' || body.error.code === 50)) {
        ({ res, body } = await call('genai'));
        models = ['genai'];
    }
    if (!body || body.status !== 'success') {
        const e = new Error(describeError(body, res && res.status));
        e.code = body && body.error ? body.error.code : null;
        e.type = body && body.error ? body.error.type : 'upstream_error';
        throw e;
    }
    const t = body.type || {};
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null);
    const generators = t.ai_generators && typeof t.ai_generators === 'object'
        ? Object.entries(t.ai_generators).filter(([, v]) => typeof v === 'number').sort((a, b) => b[1] - a[1]).slice(0, 3)
            .map(([name, score]) => ({ name, score: Math.round(score * 1000) / 1000 }))
        : [];
    return { provider: 'sightengine', models, ai: num(t.ai_generated), deepfake: num(t.deepfake), generators };
}

/** A short message for the screen. Never includes credentials. */
function describeError(body, status) {
    const err = body && body.error;
    if (!err) return `The detection service returned an unexpected response (HTTP ${status || '?'}).`;
    switch (err.type) {
        case 'credentials_error': return 'The detection service rejected the API credentials. Check the SIGHTENGINE_API_USER and SIGHTENGINE_API_SECRET secrets.';
        case 'usage_limit': return 'The detection service usage limit has been reached. Try again later or upgrade the plan.';
        case 'media_error': return `The detection service could not read this image (${String(err.message || 'unsupported file').slice(0, 100)}).`;
        default: return `The detection service reported an error (${String(err.type || 'unknown')}).`;
    }
}
