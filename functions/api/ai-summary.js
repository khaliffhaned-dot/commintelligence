import { json, extractJson } from '../_lib/intel.js';
import { replyOf } from '../_lib/tag-routing.js';
import { route } from '../_lib/ai-router.js';

// GET /api/ai-summary -> AI-generated summary of recent coverage
export async function onRequestGet({ env, data }) {
    if (!env.DB || !env.AI) return json({ error: 'Missing D1 or AI binding.' }, 500);

    const now = Math.floor(Date.now() / 1000);
    const since = now - 86400; // the last 24 hours: this is the summary of the day

    const { results: headlines } = await env.DB.prepare(
        'SELECT title, source, sentiment, sector FROM items WHERE published_at >= ? AND classified = 1 ORDER BY published_at DESC LIMIT 15'
    ).bind(since).all();

    if (!headlines.length) return json({ summary: 'No classified coverage in the last 24 hours.', grounded: 0 });

    const list = headlines.map((h) => `- [${h.sentiment || 'Untagged'}] ${h.title} (${h.source || 'Unknown'})`).join('\n');
    const prompt = `You are a PR analyst for Malaysia. Summarise today's coverage (the last 24 hours) in 2-3 sentences. Be factual. Do not invent numbers. Label any inference as an estimate. Then suggest ONE concrete next step for a communications team, in one sentence, grounded in these headlines (for example monitor a developing story, prepare a holding statement, or brief a spokesperson). Do not promise outcomes.\n\nHeadlines:\n${list}\n\nReturn JSON: { "summary": "...", "action": "..." }`;

    try {
        const { result } = await route(env, 'text.summarize', { messages: [{ role: 'user', content: prompt }] }, { orgId: data?.auth?.org?.id });
        // The model answers in its own reply shape ({ response }, { choices }, or text); read it, then take the JSON out of it.
        const raw = replyOf(result);
        let parsed = raw && typeof raw === 'object' ? raw : null;
        if (!parsed) { try { parsed = extractJson(String(raw || '')); } catch { parsed = null; } }
        const text = parsed && typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim() : (!parsed && String(raw || '').trim() ? String(raw).trim() : '');
        if (!text) return json({ error: 'The AI did not return a summary. Try again in a moment.' }, 502);
        return json({ summary: text.slice(0, 900), action: parsed && typeof parsed.action === 'string' ? parsed.action.slice(0, 300) : '', grounded: headlines.length });
    } catch (e) {
        return json({ error: String(e.message || e).slice(0, 120) }, 500);
    }
}
