import { extractJson } from './intel.js';

// The visual analysis of a video: each still frame is read once, then the frames are combined into one picture of the whole clip.
// Everything here is an AI reading of a few moments, never a finding about the whole video. Nothing is invented: a field the model leaves out stays empty.

export const RISK_CHECKS = ['Violence or harm', 'Adult or suggestive content', 'Racial sensitivity', 'Religious sensitivity', 'Political content', 'Alcohol, gambling or age-restricted goods', 'Signs of editing or manipulation', 'People and privacy'];
const LEVEL = { None: 0, Low: 1, Medium: 2, High: 3 };
const NAMES = ['None', 'Low', 'Medium', 'High'];

export const FRAME_ANALYSIS_PROMPT = `You are a senior visual-intelligence analyst for a Malaysian communications team. Look at this single video frame and report only what is visible.
Never name a person or guess who someone is from their face. Do not say whether the frame is real or AI-made; you may point out visible signs of editing.
Return only JSON with these keys: {"description": "2 to 3 sentences on the scene, the subjects and what they are doing",
"text": ["every legible word, caption, lower-third or sign, copied exactly"], "logos": ["company or brand logos you can clearly identify"],
"people": "one sentence on how many people and what they do, without naming anyone", "brandSafety": "Safe" | "Neutral" | "High-Risk",
"riskChecks": [exactly these ${RISK_CHECKS.length} in order, each {"check": name, "severity": "None" | "Low" | "Medium" | "High", "details": "one short sentence or Nothing seen."}: ${RISK_CHECKS.map((c) => `"${c}"`).join(', ')}]}
Be specific. If a list is empty, leave it empty. Do not guess.`;

const clean = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const list = (v, cap, n = 120) => { const seen = new Set(); return (Array.isArray(v) ? v : []).map((x) => clean(typeof x === 'object' && x ? (x.name ?? x.text ?? '') : x, n)).filter((t) => { const k = t.toLowerCase(); if (!t || seen.has(k)) return false; seen.add(k); return true; }).slice(0, cap); };
export const severity = (v) => { const s = String(v ?? '').toLowerCase(); return /high|severe|critical/.test(s) ? 'High' : /med|moderate/.test(s) ? 'Medium' : /low|minor/.test(s) ? 'Low' : 'None'; };
const safety = (v) => { const s = String(v ?? '').toLowerCase(); return /high|risk|unsafe/.test(s) ? 'High-Risk' : /safe/.test(s) ? 'Safe' : s ? 'Neutral' : ''; };

/** One frame's answer, tidied into a fixed shape. */
export function normaliseFrame(obj) {
    const o = obj && typeof obj === 'object' ? obj : {};
    const checks = (Array.isArray(o.riskChecks ?? o.risk_checks) ? (o.riskChecks ?? o.risk_checks) : []).filter((c) => c && typeof c === 'object')
        .map((c) => ({ check: clean(c.check ?? c.checkName ?? c.name, 60), severity: severity(c.severity), details: clean(c.details ?? c.detail, 200) || 'Nothing seen.' })).filter((c) => c.check).slice(0, 12);
    return { description: clean(o.description, 400), text: list(o.text, 12), logos: list(o.logos, 12), people: clean(o.people, 200), brandSafety: safety(o.brandSafety ?? o.brand_safety), riskChecks: checks };
}

/** Reads one frame with the vision models in turn; the first usable answer wins. Returns the strings seen (for client matching) and the full reading. */
export async function readFrameFull(env, dataUri, orgId, ask) {
    const { askModels, visionModels } = await import('./vision-models.js');
    for (const model of visionModels(env).slice(0, 2)) {
        try {
            const r = await (ask || askModels)(env, { prompt: FRAME_ANALYSIS_PROMPT, image: dataUri, task: 'audio-frame', orgId, maxTokens: 1500, expectJson: true, only: [model] });
            const a = r.answers[0];
            const obj = a && (a.json || (() => { try { return extractJson(a.text); } catch { return null; } })());
            if (obj) { const f = normaliseFrame(obj); return { seen: [...f.text, ...f.logos], analysis: f }; }
        } catch (e) { console.warn('frame analysis failed', model, String((e && e.message) || e).slice(0, 100)); }
    }
    return { seen: [], analysis: null };
}

/** Combines the frames into one picture of the clip. frames: [{ t, thumb, analysis }]. The worst reading of each check wins, with the time it was seen. */
export function buildVisual(frames) {
    const read = frames.filter((f) => f.analysis && (f.analysis.description || f.analysis.riskChecks.length));
    if (!read.length) return null;
    const perFrame = read.map((f) => {
        const worst = f.analysis.riskChecks.reduce((a, c) => (LEVEL[c.severity] > LEVEL[a] ? c.severity : a), 'None');
        return { t: f.t, thumb: f.thumb || '', description: f.analysis.description, people: f.analysis.people, text: f.analysis.text, logos: f.analysis.logos, brandSafety: f.analysis.brandSafety, worst };
    });
    const byName = new Map();
    for (const f of read) for (const c of f.analysis.riskChecks) {
        const key = c.check.toLowerCase(), cur = byName.get(key);
        if (!cur || LEVEL[c.severity] > LEVEL[cur.severity]) byName.set(key, { check: c.check, severity: c.severity, details: c.details, t: f.t });
    }
    const order = (c) => { const i = RISK_CHECKS.findIndex((n) => n.toLowerCase() === c.check.toLowerCase()); return i < 0 ? 99 : i; };
    const riskChecks = [...byName.values()].sort((a, b) => order(a) - order(b));
    const worst = riskChecks.reduce((a, c) => (LEVEL[c.severity] > LEVEL[a] ? c.severity : a), 'None');
    const ratings = read.map((f) => f.analysis.brandSafety).filter(Boolean);
    const brandSafety = worst === 'High' || ratings.includes('High-Risk') ? 'High-Risk' : worst === 'Medium' || ratings.includes('Neutral') ? 'Neutral' : ratings.length ? 'Safe' : 'Neutral';
    return {
        framesRead: frames.length, framesAnalysed: read.length, brandSafety, worst, flagged: riskChecks.filter((c) => c.severity !== 'None').length,
        frames: perFrame, riskChecks,
        text: list(read.flatMap((f) => f.analysis.text), 20), logos: list(read.flatMap((f) => f.analysis.logos), 20),
    };
}
export const SEVERITIES = NAMES;
