import { json, extractJson } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { route } from '../_lib/ai-router.js';
import { replyOf } from '../_lib/tag-routing.js';
import { loadClient } from '../_lib/clientaccess.js';

// POST /api/amec-guide { question?, clientId?, stages?: [{ key, title, items, entered }], objectives?: n }
//   -> { answer, steps: [{ title, where, how, example }], gap }
// The AMEC guide: an AI that knows the AMEC Barcelona Principles 4.0 and the Integrated Evaluation Framework, explains them in plain words, and
// tells the person, step by step, what to enter and WHERE in this app to get a result. It works from the gaps in their own evaluation chain
// (which stages are empty). It never invents results, numbers or outcomes, and never suggests advertising value equivalents (AVEs).
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const STAGES = ['objectives', 'inputs', 'activities', 'outputs', 'outtakes', 'outcomes', 'impact'];

export const GUIDE = `You are the AMEC measurement guide inside PRVAiL, a Malaysian communications-intelligence app. You are an expert in the AMEC Barcelona Principles 4.0 and the AMEC Integrated Evaluation Framework: Objectives, Inputs, Activities, Outputs, Outtakes, Outcomes, Impact. Explain in plain words for a busy PR practitioner. Rules: coverage and mentions are OUTPUTS, not results; never recommend advertising value equivalents (AVEs); never invent results, survey numbers or figures; say what a person must measure and enter themselves.
Where things are in the app: "Objectives & Report" (set an objective with a metric, comparator and target, and read the evaluation chain); "Outcomes & Impact" (enter an indicator by stage: input = budget or staff hours, activity = releases or events, outtake = survey awareness or recall, outcome = enquiries, sign-ups or web visits, impact = sales, market share or a reputation score; each with a value, unit, date and a note on where it came from); "Client Coverage" (the watchlist and the matched mentions that become outputs and outtakes). Steps must use those screens and names only.`;

export function guidePrompt({ question, client, stages, objectives }) {
    const gaps = stages.filter((s) => !s.items).map((s) => s.key);
    const chain = stages.map((s) => `- ${s.key}: ${s.items} item${s.items === 1 ? '' : 's'}${s.entered ? ` (${s.entered} entered by a person)` : ''}`).join('\n');
    return `${GUIDE}

The person works for ${client ? `the client "${client}"` : 'their organisation (all coverage)'}. Their evaluation chain right now:
${chain || '(not available)'}
Objectives set: ${objectives}.
Empty stages: ${gaps.length ? gaps.join(', ') : 'none'}.

Question: ${question || 'What should I add first to get a meaningful AMEC result?'}

Answer the question, then give the steps in order, starting with the most valuable empty stage for the question. Return JSON only: { "answer": "2-4 sentences", "steps": [ { "title": "short action", "where": "the screen name in the app", "how": "exactly what to enter, field by field", "example": "a realistic example value or wording, marked as an example" } ], "gap": "the one stage to fill first and why, one sentence" } with at most 6 steps.`;
}

export function cleanGuide(p) {
    const o = p && typeof p === 'object' ? p : {};
    const steps = (Array.isArray(o.steps) ? o.steps : []).slice(0, 6).map((s) => ({ title: clip(s && s.title, 120), where: clip(s && s.where, 80), how: clip(s && s.how, 400), example: clip(s && s.example, 200) })).filter((s) => s.title);
    return { answer: clip(o.answer, 800), steps, gap: clip(o.gap, 240) };
}

export async function onRequestPost({ request, env, data }) {
    if (!env.AI) return json({ error: 'The AMEC guide is not available right now.' }, 503);
    let b; try { b = await request.json(); } catch { return json({ error: 'Send JSON: { "question": "..." }.' }, 400); }
    b = b && typeof b === 'object' ? b : {};
    const auth = data.auth, orgId = auth.org.id;
    const question = clip(b.question, 600);
    let client = '';
    if (b.clientId) { const c = await loadClient(env, auth, b.clientId); if (!c) return json({ error: 'Client not found.' }, 404); client = c.name; }
    const given = new Map((Array.isArray(b.stages) ? b.stages : []).map((s) => [String(s && s.key), s]));
    const stages = STAGES.map((k) => { const s = given.get(k); return { key: k, items: Math.max(0, Math.min(999, Number(s && s.items) || 0)), entered: Math.max(0, Math.min(999, Number(s && s.entered) || 0)) }; });
    if (!(await allowAttempt(env, `amecg:${orgId}`, 30, 3600))) return json({ error: 'Too many questions. Try again later.' }, 429);
    const quota = await consume(env, auth, 'ai_request');
    if (!quota.ok) return limitResponse(quota, 'ai_request');
    try {
        const { result, model } = await route(env, 'text.amec', { messages: [{ role: 'user', content: guidePrompt({ question, client, stages, objectives: Math.max(0, Math.min(999, Number(b.objectives) || 0)) }) }] }, { orgId });
        const raw = replyOf(result);
        let parsed = raw && typeof raw === 'object' ? raw : null;
        if (!parsed) { try { parsed = extractJson(String(raw || '')); } catch { parsed = null; } }
        const out = cleanGuide(parsed);
        if (!out.answer && !out.steps.length) return json({ error: 'The guide did not return an answer. Try again in a moment.' }, 502);
        return json({ ...out, model: model || null }, 200, { 'Cache-Control': 'no-store' });
    } catch (e) {
        console.error('amec guide failed', (e && e.message) || e);
        return json({ error: 'The guide could not answer right now. Try again in a moment.' }, 502);
    }
}
