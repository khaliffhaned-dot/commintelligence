import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { route } from '../_lib/ai-router.js';
import { replyOf } from '../_lib/tag-routing.js';
import { CAT_LABELS, R3_NOTE, detect3R } from '../_lib/r3.js';

// POST /api/r3-explain { id } -> { explanation }: why one stored story was read as race, religion or royalty (and heated or not).
// It explains the keyword reading only. It never says whether anything unlawful was said, and it is an AI estimate.
export async function onRequestPost({ request, env, data }) {
    if (!env.AI) return json({ error: 'The AI is not available.' }, 503);
    const auth = data.auth;
    let b; try { b = await request.json(); } catch { return json({ error: 'Send JSON: { "id": "..." }.' }, 400); }
    const id = String((b && b.id) || '').slice(0, 120);
    if (!id) return json({ error: 'Say which story to explain.' }, 400);
    const row = await env.DB.prepare('SELECT title, source FROM items WHERE id = ?').bind(id).first();
    if (!row) return json({ error: 'That story was not found.' }, 404);
    const d = detect3R(row.title);
    if (!d) return json({ error: 'That story is not in 3R Watch.' }, 400);
    if (!(await allowAttempt(env, `r3x:${auth.org.id}`, 40, 3600))) return json({ error: 'Too many explanations. Try again later.' }, 429);
    const quota = await consume(env, auth, 'ai_request');
    if (!quota.ok) return limitResponse(quota, 'ai_request');

    const cats = d.cats.map((c) => CAT_LABELS[c]).join(', ');
    const prompt = `A Malaysian news headline was flagged by a keyword reader as touching ${cats}${d.heated ? ', with heated wording' : ', without heated wording'}.\nHeadline: "${String(row.title).slice(0, 300)}"\nMatched words: ${(d.hits || []).slice(0, 8).join(', ') || 'none recorded'}\n\nIn 2-3 plain sentences say why a communications team might care and what to check in the story itself. Do not say whether anything is unlawful, seditious or an offence, and do not predict outcomes. Say it is an estimate from the headline only.`;
    try {
        const { result, model } = await route(env, 'text.explain', { messages: [{ role: 'user', content: prompt }] }, { orgId: auth.org.id });
        const raw = replyOf(result);
        const text = (typeof raw === 'string' ? raw : raw && raw.response ? String(raw.response) : '').trim();
        if (!text) return json({ error: 'The AI did not return an explanation.' }, 502);
        return json({ explanation: text.slice(0, 700), model, note: R3_NOTE }, 200, { 'Cache-Control': 'no-store' });
    } catch (e) {
        console.error('r3 explain failed', (e && e.message) || e);
        return json({ error: 'The explanation could not be written. Try again shortly.' }, 502);
    }
}
