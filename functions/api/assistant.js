import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { ask, MAX_MESSAGE } from '../_lib/assistant.js';

// Ask PRVAiL: questions about this organisation's coverage, clients, pitches, contacts and work, answered from its own data with sources.
// POST /api/assistant   { question, history?: [{ role: 'user'|'assistant', content }], clientId? }
//   -> { answer, sources: [{ n, title, url, source, date }], tools: [...], models: [...] }
// Reads only; changes nothing. Counts as one AI request against the plan.
const PER_USER_PER_HOUR = 60;

export async function onRequestPost({ request, env, data }) {
    if (!env.AI) return json({ error: 'AI is not available right now.' }, 503);
    let b; try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const question = String(b.question || '').trim();
    if (question.length < 2) return json({ error: 'Type a question.' }, 400);
    if (question.length > MAX_MESSAGE) return json({ error: `Keep the question under ${MAX_MESSAGE} characters.` }, 400);
    const history = Array.isArray(b.history) ? b.history.slice(-8) : [];
    if (!(await allowAttempt(env, `assistant:${data.auth.user.id}`, PER_USER_PER_HOUR, 3600))) return json({ error: `You have asked ${PER_USER_PER_HOUR} questions in the last hour. Try again shortly.` }, 429);
    const quota = await consume(env, data.auth, 'ai_request');
    if (!quota.ok) return limitResponse(quota, 'ai_request');
    try {
        const out = await ask({ env, data, question, history, clientId: b.clientId ? String(b.clientId).slice(0, 80) : null });
        return json(out, 200, { 'Cache-Control': 'no-store' });
    } catch (e) {
        console.error('assistant failed', e && e.message);
        return json({ error: 'The assistant could not answer just now. Try again in a moment.' }, 502);
    }
}
