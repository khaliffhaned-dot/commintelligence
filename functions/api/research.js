import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { loadClient } from '../_lib/clientaccess.js';
import { MAX_QUESTION, research } from '../_lib/research.js';

// POST /api/research { question, days?, clientId?, live? } -> a cited report. See _lib/research.js for how it works.
// It reads only (the stored archive, plus GDELT's open archive when live is not false), changes nothing, and counts as one AI request.
const PER_USER_PER_HOUR = 12;

export async function onRequestPost({ request, env, data }) {
    if (!env.AI) return json({ error: 'AI is not available right now.' }, 503);
    let b; try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const question = String(b.question || '').replace(/\s+/g, ' ').trim();
    if (question.length < 6) return json({ error: 'Ask a full question, for example "What is being said about Bank Negara\'s rate decision?"' }, 400);
    if (question.length > MAX_QUESTION) return json({ error: `Keep the question under ${MAX_QUESTION} characters.` }, 400);
    const days = Math.min(Math.max(parseInt(b.days, 10) || 90, 1), 1825);
    if (!(await allowAttempt(env, `research:${data.auth.user.id}`, PER_USER_PER_HOUR, 3600))) return json({ error: `You have run ${PER_USER_PER_HOUR} research reports in the last hour. Try again shortly.` }, 429);
    let clientName = null;
    if (b.clientId) { const c = await loadClient(env, data.auth, String(b.clientId).slice(0, 80), { columns: 'id, name' }); clientName = c ? c.name : null; }
    const quota = await consume(env, data.auth, 'ai_request');
    if (!quota.ok) return limitResponse(quota, 'ai_request');
    try {
        const out = await research({ env, orgId: data.auth.org.id, question, clientName, days, live: b.live !== false });
        return json(out, 200, { 'Cache-Control': 'no-store' });
    } catch (e) {
        console.error('research failed', e && e.message);
        return json({ error: 'The research could not be completed just now. Try again in a moment.' }, 502);
    }
}
