import { json, extractJson } from '../_lib/intel.js';
import { route } from '../_lib/ai-router.js';
import { replyOf } from '../_lib/tag-routing.js';
import { allowAttempt } from '../_lib/auth.js';

// POST /api/period-summary { client, period, mentions, net, mix, sources[], headlines[{title,source,sentiment}], insights[] }
//   -> { summary, action }: a short written summary of one client's weekly or monthly coverage, for the report PDF.
// The numbers and headlines come from the report being built, so the summary can only talk about what the report shows. It is an AI estimate.
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export async function onRequestPost({ request, env, data }) {
    if (!env.AI) return json({ error: 'The AI is not available.' }, 503);
    const orgId = data.auth.org.id;
    if (!(await allowAttempt(env, `psum:${orgId}`, 30, 3600))) return json({ error: 'Report limit reached. Try again later.' }, 429);
    let b; try { b = await request.json(); } catch { return json({ error: 'Send JSON.' }, 400); }
    const heads = (Array.isArray(b.headlines) ? b.headlines : []).slice(0, 20).map((h) => `- [${clip(h && h.sentiment, 12) || 'Untagged'}] ${clip(h && h.title, 200)} (${clip(h && h.source, 60) || 'Unknown'})`);
    if (!heads.length) return json({ error: 'There are no headlines to summarise.' }, 400);
    const mix = b.mix || {}, num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    const facts = [`Client: ${clip(b.client, 80)}`, `Period: ${clip(b.period, 60)}`, `Mentions: ${num(b.mentions)}`,
        `Sentiment: ${num(mix.Positive)} positive, ${num(mix.Neutral)} neutral, ${num(mix.Negative)} negative${b.net === null || b.net === undefined ? '' : ', net ' + num(b.net)}`,
        `Main sources: ${(Array.isArray(b.sources) ? b.sources : []).slice(0, 5).map((s) => clip(s, 60)).join(', ') || 'none'}`,
        ...(Array.isArray(b.insights) ? b.insights.slice(0, 6).map((t) => `Change: ${clip(t, 200)}`) : [])].join('\n');
    const prompt = `You are a PR analyst for Malaysia writing the summary at the top of a client's coverage report. Using ONLY the facts and headlines below, write 3-4 sentences: the tone and volume, the main themes, and anything that needs attention. Be factual. Do not invent numbers or events. Label any inference as an estimate. Then give ONE concrete next step, in one sentence, for the communications team at ${clip(data.auth.org.name, 80) || 'the organisation'} on behalf of ${clip(b.client, 80) || 'the client'}: name the client in it and tie it to a headline or change above. Do not promise outcomes.\n\n${facts}\n\nHeadlines:\n${heads.join('\n')}\n\nReturn JSON: { "summary": "...", "action": "..." }`;
    try {
        const { result } = await route(env, 'text.summarize', { messages: [{ role: 'user', content: prompt }], max_tokens: 700 }, { orgId });
        const raw = replyOf(result);
        let parsed = raw && typeof raw === 'object' ? raw : null;
        if (!parsed) { try { parsed = extractJson(String(raw || '')); } catch { parsed = null; } }
        const summary = parsed && typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim() : (!parsed ? String(raw || '').trim() : '');
        if (!summary) return json({ error: 'The AI did not return a summary.' }, 502);
        return json({ summary: summary.slice(0, 1200), action: parsed && typeof parsed.action === 'string' ? parsed.action.slice(0, 300) : '' });
    } catch (e) {
        console.warn('period summary failed', String((e && e.message) || e).slice(0, 120));
        return json({ error: 'The summary could not be written. The report is built without it.' }, 502);
    }
}
