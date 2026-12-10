// Image analysis: the instruction the AI is given, and the clean-up of what it sends back.
// The model does not always follow the requested shape (missing keys, snake_case, a comma-separated string instead of a list), so
// everything is normalised here before the screen or the PDF draws it. Every field beyond the first three is optional.

/** The checks every image is held against, in this order. Race, religion and politics are the sensitivities that matter most in Malaysia. */
export const RISK_CHECKS = [
    'Violence or harm', 'Adult or suggestive content', 'Racial sensitivity', 'Religious sensitivity', 'Political content',
    'Alcohol, gambling or age-restricted goods', 'Signs of editing or manipulation', 'People and privacy',
] as const;

export const IMAGE_ANALYSIS_PROMPT = `
You are a senior visual-intelligence analyst for a Malaysian communications team. Look closely at the image and report only what is actually visible.
Never name a person or guess who someone is from their face. Do not say whether the image is real, fake or AI-made; you may only point out visible signs of editing.
Return a single valid JSON object with these keys:
1. "description": 4 to 6 sentences covering the setting, the main subjects and what they are doing, the composition, the mood, and anything unusual.
2. "identifiedObjects": 8 to 15 specific strings (objects, people described by role or clothing, the place, the activity, brands or logos you can read), most important first.
3. "brandSafety": one of "Safe", "Neutral" or "High-Risk".
4. "brandSafetyReasoning": 2 to 3 sentences saying exactly what in the image led to that rating, or why nothing did.
5. "textInImage": every legible word, sign, caption or logo text, copied exactly; an empty array if there is none.
6. "peopleAndSetting": one or two sentences on how many people there are, what they wear and do, and what kind of place it is, without naming anyone.
7. "riskChecks": an array with exactly these ${RISK_CHECKS.length} checks, in this order: ${RISK_CHECKS.map((c) => `"${c}"`).join(', ')}. Each item has "check", "severity" ("None", "Low", "Medium" or "High") and "details" (one sentence naming what you saw, or "Nothing seen.").
8. "suitableFor": 2 to 4 channels or uses where a brand could use this image well.
9. "avoidFor": 2 to 4 uses or contexts where it would be risky or a poor fit.
10. "recommendedActions": 3 to 5 concrete steps for the communications team, most important first.
11. "confidence": "Low", "Medium" or "High", for how clearly you could see and judge the image.
12. "limitations": one sentence on what cannot be told from the picture alone.
Be specific, never generic. If something is unclear, say so instead of guessing.
`;

export type Severity = 'None' | 'Low' | 'Medium' | 'High';
export interface RiskCheck { check: string; severity: Severity; details: string }
export interface ImageReport {
    description: string; objects: string[]; brandSafety: 'Safe' | 'Neutral' | 'High-Risk';
    reasoning: string; text: string[]; people: string; riskChecks: RiskCheck[];
    suitableFor: string[]; avoidFor: string[]; actions: string[]; confidence: '' | 'Low' | 'Medium' | 'High'; limitations: string;
}

/** The app HTML-escapes every AI string once when it arrives; undo that so the screen and the PDF can each escape (or not) once themselves. */
const unescapeHtml = (s: string) => s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e: string) => {
    const k = e.toLowerCase();
    if (k === 'amp') return '&'; if (k === 'lt') return '<'; if (k === 'gt') return '>'; if (k === 'quot') return '"'; if (k === 'apos') return "'";
    const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
});
export const plainText = (v: unknown): string => unescapeHtml(String(v ?? '')).replace(/\s+/g, ' ').trim();
export const plainList = (v: unknown, cap: number): string[] => list(v, cap);
const text = (v: unknown): string => unescapeHtml(String(v ?? '')).replace(/\s+/g, ' ').trim();
const first = (d: any, ...keys: string[]) => keys.map((k) => d?.[k]).find((v) => v !== undefined && v !== null);
const list = (v: unknown, cap: number): string[] => {
    const raw = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\n|;|,(?![^(]*\))/) : [];
    const seen = new Set<string>();
    return raw.map((o) => text(typeof o === 'object' && o ? ((o as any).name ?? (o as any).text ?? (o as any).label ?? (o as any).action ?? '') : o).replace(/^[-•*\d.)\s]+/, ''))
        .filter((t) => { const k = t.toLowerCase(); if (!t || seen.has(k)) return false; seen.add(k); return true; }).slice(0, cap);
};
const severity = (v: unknown): Severity => {
    const s = String(v ?? '').toLowerCase();
    return /high|severe|critical/.test(s) ? 'High' : /med|moderate/.test(s) ? 'Medium' : /low|minor/.test(s) ? 'Low' : 'None';
};

/** Turns whatever the model returned into one predictable shape. Nothing is invented: a field the model left out stays empty. */
export function normaliseImageReport(data: any): ImageReport {
    const safetyRaw = String(first(data, 'brandSafety', 'brand_safety') ?? '').toLowerCase();
    const checks = first(data, 'riskChecks', 'risk_checks');
    const conf = String(data?.confidence ?? '').toLowerCase();
    return {
        description: text(first(data, 'description', 'summary')) || 'The model did not return a description for this image.',
        objects: list(first(data, 'identifiedObjects', 'identified_objects', 'objects'), 30),
        brandSafety: /high|risk|unsafe/.test(safetyRaw) ? 'High-Risk' : /safe/.test(safetyRaw) ? 'Safe' : 'Neutral',
        reasoning: text(first(data, 'brandSafetyReasoning', 'brand_safety_reasoning')),
        text: list(first(data, 'textInImage', 'text_in_image'), 20),
        people: text(first(data, 'peopleAndSetting', 'people_and_setting')),
        riskChecks: (Array.isArray(checks) ? checks : []).filter((c) => c && typeof c === 'object').map((c: any) => ({
            check: text(first(c, 'check', 'checkName', 'name')), severity: severity(c.severity), details: text(first(c, 'details', 'detail')) || 'Nothing seen.',
        })).filter((c) => c.check).slice(0, 12),
        suitableFor: list(first(data, 'suitableFor', 'suitable_for'), 6),
        avoidFor: list(first(data, 'avoidFor', 'avoid_for'), 6),
        actions: list(first(data, 'recommendedActions', 'recommended_actions'), 6),
        confidence: /high/.test(conf) ? 'High' : /med/.test(conf) ? 'Medium' : /low/.test(conf) ? 'Low' : '',
        limitations: text(data?.limitations),
    };
}
