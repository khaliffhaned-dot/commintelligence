// Forensic review of one image for signs of AI generation or manipulation, by every vision model, in up to two passes.
//
// Pass 1 is a systematic checklist (hands, faces, background, text, lighting, geometry, textures). Each model must name WHAT it sees and WHERE.
// Pass 2 runs only for a model that found nothing: it is asked to look again for specific artifacts and to say plainly when there are none.
// Pass 2 can raise a verdict only when it brings back strong findings that name a region. A model that is made to "find three things" will
// find three things, real or not, and this result may be shown to a client as "your image looks fake", so an unsupported impression never
// moves the verdict. The result is still an opinion from how the picture looks, never proof.
import { askModels } from './vision-models.js';

// These models think before they answer. The budget must cover the thinking AND the answer, or the answer comes back empty.
export const REVIEW_MAX_TOKENS = 4000;
export const REVIEW_TIMEOUT_MS = 60000; // a model that has not answered by then is left out, so the other one's answer is shown without a long wait

export const FORENSIC_SYSTEM = `You are a forensic image analyst who looks for signs of AI generation, deepfakes and manipulation.
Be thorough and specific. Do not assume the image is real and do not assume it is synthetic: report what you can actually see.
"Looks natural" and "looks AI" are not findings. A finding names a specific observation and the region of the image where it is.
Modern generators are very realistic and real photos have flaws (compression, motion blur, odd crops), so say Inconclusive when you cannot tell.
Reply with a single JSON object only: no markdown, no commentary.`;

export const CHECKLIST = `1. HANDS AND FINGERS: count digits, check joints, look for fingers fusing with objects (pens, cups, phones), unnatural bends, extra or missing digits.
2. FACES AND EYES: symmetry, pupil shape, teeth, ears, skin texture (real pores or plastic smoothness), hair strands.
3. BACKGROUND: ghost or smudged figures, people who do not resolve, impossible geometry, duplicated elements, objects blending together.
4. TEXT AND LOGOS: warped letterforms, inconsistent fonts, gibberish, text that ignores perspective.
5. LIGHTING AND SHADOWS: shadow direction, reflections that match the light sources, impossible highlights.
6. OBJECTS AND GEOMETRY: melting edges, objects merging, impossible physics, symmetry artifacts.
7. TEXTURES: repeating patterns, inconsistent noise, plastic skin.`;

export const FORENSIC_USER = `Is this image AI-generated or manipulated? Take a quick look at hands, faces, background, text, lighting and textures, and report only what you can point to (at most 3 findings, each one short, with where it is).

Reply with ONLY this JSON:
{"verdict":"AI-generated"|"Likely AI-generated"|"Inconclusive"|"Likely authentic","confidence":0-100,"findings":[{"category":"hands","observation":"...","region":"...","strength":"strong"|"weak"|"none"}],"top_evidence":["..."]}
Use an empty findings array if nothing stands out.

Rules for the JSON:
- A finding is a DEFECT: something that looks wrong and could only come from generation or editing (a sixth finger, melted text, a face that does not resolve). Never list things that look fine (natural hands, consistent lighting, sharp text), the picture's quality, a watermark or a broadcast overlay.
- "strength" is how clearly that defect can be seen: strong = obvious and you can point to it, weak = doubtful. Use "strong" only for a defect you are sure about.
- "top_evidence" holds defects only. Use an empty array when you found none.
- With no defect found, the verdict is "Likely authentic" or "Inconclusive", never "AI-generated". Very high quality is not evidence.`;

export const RECHECK_USER = `A first review of this image found no clear signs of AI generation. Look again, more carefully, at hands, faces, background figures, text, lighting, geometry and texture.
List only specific artifacts you can point to, each with its region and strength. If there are fewer than three, say so: do NOT invent findings to reach a number. If you still find nothing, return an empty findings array and keep your verdict.
Reply with ONLY the same JSON schema.`;

const RANK = { 'likely authentic': 0, inconclusive: 1, 'likely ai-generated': 2, 'ai-generated': 3 };
const SCORE = { 'ai-generated': 1, 'likely ai-generated': 0.75, inconclusive: 0.5, 'likely authentic': 0.25, authentic: 0 };
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
// Case, stray punctuation and "AI generated" without the hyphen must not make a usable verdict look unusable.
const norm = (v) => String(v || '').trim().toLowerCase().replace(/[.!"'`*]/g, '').replace(/\bai[ _]generated\b/g, 'ai-generated').replace(/\s+/g, ' ').trim();
export const verdictScore = (v) => SCORE[norm(v)];
const scoreToVerdict = (s) => (s >= 0.875 ? 'AI-generated' : s >= 0.625 ? 'Likely AI-generated' : s > 0.375 ? 'Inconclusive' : 'Likely authentic');

/** The seven areas of the checklist, in order, with the label shown to people. "other" holds anything a model reported outside them. */
export const CATEGORIES = [['hands', 'Hands and fingers'], ['faces', 'Faces and eyes'], ['background', 'Background'], ['text', 'Text and logos'], ['lighting', 'Lighting and shadows'], ['geometry', 'Objects and geometry'], ['texture', 'Textures'], ['other', 'Other']];
const BUCKETS = [['hands', /hand|finger|digit|thumb/i], ['faces', /face|facial|eye|pupil|teeth|tooth|ear\b|ears\b|hair|skin|mouth|lip/i], ['text', /text|logo|letter|font|sign\b|writing|caption/i],
    ['lighting', /light|shadow|reflect|highlight/i], ['texture', /textur|pattern|noise|smooth|grain/i], ['background', /background|crowd|figure|person in the|people/i], ['geometry', /geometr|object|edge|physic|symmetr|perspective|merg/i]];
/** Maps whatever a model called a category ("Hands & fingers", "eye detail") to one of the seven keys. */
export const categoryOf = (label) => { const t = String(label || ''); const hit = BUCKETS.find(([, re]) => re.test(t)); return hit ? hit[0] : 'other'; };

// Models often list what looks FINE as if it were a finding ("hands are natural"). That is not a defect and must not count for or against the image.
const NOT_A_DEFECT = /\b(natural(ly)?|normal|consistent|coherent|correct(ly)?|realistic|plausible|well[- ]formed|well[- ]lit|sharp|clear|crisp|no (visible |obvious |clear |apparent )?(sign|artifact|artefact|defect|anomal|issue)\w*|not (overly |too |visibly )?(symmetric|unnatural|distorted|blurred|warped)\w*|looks? (real|fine|authentic|genuine)|appears? (to be )?(real|authentic|natural|genuine)|high[- ](image |resolution )?quality|quality (is|looks?|appears?)|watermark|broadcast|screenshot|overlay)\b/i;

/** The reply as { verdict, confidence 0-100, findings, evidence } or null when it has no usable verdict. */
export function parseForensic(json) {
    if (!json || typeof json !== 'object') return null;
    const verdict = Object.keys(SCORE).includes(norm(json.verdict)) ? String(json.verdict).trim() : null;
    if (!verdict) return null;
    const conf = Number(json.confidence);
    const findings = (Array.isArray(json.findings) ? json.findings : []).map((f) => (typeof f === 'string' ? { observation: f, strength: 'weak' } : f)).map((f) => ({
        category: categoryOf(f && f.category), observation: clip(f && f.observation, 240), region: clip(f && f.region, 80),
        strength: ['strong', 'weak', 'none'].includes(norm(f && f.strength)) ? norm(f.strength) : 'weak',
    })).filter((f) => f.observation && !NOT_A_DEFECT.test(f.observation)).slice(0, 12);
    const evidence = (Array.isArray(json.top_evidence) ? json.top_evidence : []).map((e) => clip(e, 200)).filter((e) => e && !NOT_A_DEFECT.test(e)).slice(0, 5);
    // A suspicious verdict with no defect behind it is a feeling, not a finding: it is shown as Inconclusive.
    const said = verdictScore(verdict) ?? 0.5;
    const kept = said > 0.5 && !findings.length && !evidence.length ? 'Inconclusive' : verdict;
    return { verdict: kept, confidence: Number.isFinite(conf) ? Math.min(100, Math.max(0, conf)) : 50, findings, evidence };
}

/** Findings that can carry a verdict: strong, and tied to a place in the image. */
export const solid = (findings) => findings.filter((f) => f.strength === 'strong' && f.region);

/**
 * Combines a model's first and second look. The second look can only make the verdict MORE suspicious, and only with at least two
 * solid findings of its own; findings from both looks are kept.
 */
export function mergeForensic(first, second) {
    if (!second) return first;
    const findings = [...first.findings, ...second.findings].slice(0, 12);
    const evidence = [...first.evidence, ...second.evidence].slice(0, 5);
    const raises = (RANK[norm(second.verdict)] ?? 1) > (RANK[norm(first.verdict)] ?? 1) && solid(second.findings).length >= 2;
    return raises ? { verdict: second.verdict, confidence: second.confidence, findings, evidence } : { ...first, findings, evidence };
}

/**
 * Runs the review on every model. Returns
 * { verdict, confidence ('high'|'medium'|'low'), confidenceScore 0-100, findings (each tagged with its model), evidence, disagreement,
 *   verdicts {model: verdict}, rechecked [models], model, models, failedModels }.
 */
// Asked in place of a reviewer that failed or gave no usable verdict, so a check normally ends with three opinions.
export const BACKUP_REVIEWERS = ['@cf/meta/llama-3.2-11b-vision-instruct', '@cf/deepseek-ai/deepseek-v4.1-flash-1017', '@cf/google/gemma-4-26b-a4b-it'];

export async function forensicReview(env, image, ctx = {}) {
    const p1 = await askModels(env, { system: FORENSIC_SYSTEM, prompt: FORENSIC_USER, image, task: 'vision.ai_detect', orgId: ctx.orgId, maxTokens: REVIEW_MAX_TOKENS, expectJson: true, timeoutMs: REVIEW_TIMEOUT_MS });
    const per = {};
    // A reply with no usable verdict counts as a failure too (it used to vanish from the result without a word).
    const unreadable = [];
    for (const a of p1.answers) { const r = parseForensic(a.json); if (r) per[a.model] = r; else unreadable.push({ model: a.model, error: 'unavailable', code: 'unreadable' }); }
    let failed = [...p1.failed, ...unreadable];
    // Fill each missing opinion from the backup list, so one slow or confused model does not leave the check with fewer reviewers.
    const asked = new Set([...p1.answers.map((a) => a.model), ...p1.failed.map((f) => f.model)]);
    const backups = BACKUP_REVIEWERS.filter((m) => !asked.has(m)).slice(0, failed.length);
    if (backups.length) {
        try {
            const p2 = await askModels(env, { system: FORENSIC_SYSTEM, prompt: FORENSIC_USER, image, task: 'vision.ai_detect', orgId: ctx.orgId, maxTokens: REVIEW_MAX_TOKENS, expectJson: true, timeoutMs: REVIEW_TIMEOUT_MS, list: backups });
            for (const a of p2.answers) { const r = parseForensic(a.json); if (r) { per[a.model] = r; failed = failed.slice(1); } }
        } catch { /* the backups could not help either; the failures stand */ }
    }
    if (!Object.keys(per).length) {
        // The start of each reply goes to the server log (never to the browser) so an unusable answer can be diagnosed.
        console.error('forensic review: no usable verdict', JSON.stringify(p1.answers.map((a) => ({ json: !!a.json, start: String(a.text || '').slice(0, 300) }))), JSON.stringify(p1.failed));
        throw new Error('The review did not return a usable verdict.');
    }

    // Second look, only for the models that found nothing.
    const lenient = []; // a second look is no longer taken: it doubled the wait, and one fast pass by both models is what is wanted
    const rechecked = [];
    if (lenient.length) {
        try {
            const p2 = await askModels(env, { system: FORENSIC_SYSTEM, prompt: RECHECK_USER, image, task: 'vision.ai_detect', orgId: ctx.orgId, maxTokens: 2500, expectJson: true, only: lenient });
            for (const a of p2.answers) { const r = parseForensic(a.json); if (r && per[a.model]) { per[a.model] = mergeForensic(per[a.model], r); rechecked.push(a.model); } }
        } catch { /* the first look stands */ }
    }

    const models = Object.keys(per);
    const scores = models.map((m) => verdictScore(per[m].verdict));
    const spread = Math.max(...scores) - Math.min(...scores);
    const disagreement = spread > 0.3;
    let verdict = disagreement ? 'Inconclusive' : scoreToVerdict(scores.reduce((x, y) => x + y, 0) / scores.length);
    // An image is never called "Likely authentic" on a split or thin review: every reviewer must say authentic, at least two must have
    // answered, and none may have pointed to a defect. A missed fake is the costly mistake here, so anything less is Inconclusive.
    const anyFinding = models.some((m) => per[m].findings.length > 0);
    const allAuthentic = scores.every((x) => x <= 0.25);
    if (verdict === 'Likely authentic' && (models.length < 2 || !allAuthentic || anyFinding)) verdict = 'Inconclusive';
    const confidenceScore = Math.round(models.reduce((s, m) => s + per[m].confidence, 0) / models.length);
    const confidence = disagreement || failed.length || models.length < 2 ? 'low' : confidenceScore >= 75 ? 'high' : confidenceScore >= 45 ? 'medium' : 'low';
    return {
        verdict, confidence, confidenceScore,
        findings: models.flatMap((m) => per[m].findings.map((f) => ({ ...f, model: m }))).slice(0, 16),
        evidence: models.flatMap((m) => per[m].evidence).filter((e, i, all) => all.indexOf(e) === i).slice(0, 5).join('\n') || 'No structured findings returned.',
        disagreement, verdicts: Object.fromEntries(models.map((m) => [m, per[m].verdict])), rechecked,
        perModel: Object.fromEntries(models.map((m) => [m, { verdict: per[m].verdict, confidence: per[m].confidence }])),
        failed, // [{ model, error: 'retired' | 'unavailable' | 'empty answer', code? }], after backups filled what they could
        model: models[0], models, failedModels: failed.map((f) => f.model),
    };
}

/**
 * The forensic result as the browser may see it. Which AI did the work stays on the server: reviewers are "r1", "r2" in the order they
 * answered, a failed reviewer is just "unavailable" (never "retired"), and no model id or product name appears anywhere in the result.
 */
export function publicForensic(f) {
    const order = [...new Set([...(f.models || []), ...((f.failed || []).map((x) => x.model))])];
    const alias = (m) => `r${order.indexOf(m) + 1}`;
    return {
        verdict: f.verdict, confidence: f.confidence, confidenceScore: f.confidenceScore,
        findings: (f.findings || []).map((x) => ({ category: x.category, observation: x.observation, region: x.region, strength: x.strength, model: alias(x.model) })),
        evidence: f.evidence, disagreement: f.disagreement,
        verdicts: Object.fromEntries(Object.entries(f.verdicts || {}).map(([m, v]) => [alias(m), v])),
        perModel: Object.fromEntries(Object.entries(f.perModel || {}).map(([m, v]) => [alias(m), v])),
        failed: (f.failed || []).map((x) => ({ model: alias(x.model), error: 'unavailable', code: x.code })),
        rechecked: (f.rechecked || []).map(alias),
        models: (f.models || []).map(alias),
    };
}
