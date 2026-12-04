import { json, extractJson } from '../_lib/intel.js';
import { replyOf } from '../_lib/tag-routing.js';
import { route } from '../_lib/ai-router.js';
import { clientScope } from '../_lib/clientaccess.js';
import { compile, parseStored, withClientName } from '../_lib/watchlist.js';

// GET /api/ai-summary -> AI-generated summary of recent coverage
export async function onRequestGet({ env, data }) {
    if (!env.DB || !env.AI) return json({ error: 'Missing D1 or AI binding.' }, 500);

    const now = Math.floor(Date.now() / 1000);
    const since = now - 86400; // the last 24 hours: this is the summary of the day

    const { results: headlines } = await env.DB.prepare(
        'SELECT title, source, sentiment, sector FROM items WHERE published_at >= ? AND classified = 1 ORDER BY published_at DESC LIMIT 15'
    ).bind(since).all();

    if (!headlines.length) return json({ summary: 'No classified coverage in the last 24 hours.', grounded: 0 });

    // Which of this organisation's clients each headline names, so the next step can be about them and not about coverage in general.
    const orgName = (data && data.auth && data.auth.org && data.auth.org.name) || '';
    let watch = [];
    try {
        if (data && data.auth) {
            const sc = clientScope(data.auth, 'c.id');
            const { results: cl } = await env.DB.prepare(`SELECT c.name, c.watchlist FROM clients c WHERE c.org_id = ? AND c.archived_at IS NULL AND ${sc.clause} LIMIT 100`).bind(data.auth.org.id, ...sc.args).all();
            watch = cl.map((c) => ({ name: c.name, re: compile(withClientName(parseStored(c.watchlist), c.name)) }));
        }
    } catch { watch = []; }
    const namesIn = (t) => watch.filter((c) => c.re.include && c.re.include.test(t) && !(c.re.exclude && c.re.exclude.test(t))).map((c) => c.name);
    const named = new Set();
    const list = headlines.map((h) => { const n = namesIn(h.title); n.forEach((x) => named.add(x)); return `- [${h.sentiment || 'Untagged'}] ${h.title} (${h.source || 'Unknown'})${n.length ? ' [names client: ' + n.join(', ') + ']' : ''}`; }).join('\n');
    const who = orgName ? `the communications team at ${orgName}` : 'a communications team';
    const clientLine = watch.length ? `Its clients: ${watch.map((c) => c.name).slice(0, 30).join(', ')}.${named.size ? ' Headlines name: ' + [...named].join(', ') + '.' : ' None of these headlines name a client.'}` : 'No clients are set up yet.';
    const prompt = `You are a PR analyst for Malaysia briefing ${who}. ${clientLine}

Summarise the last 24 hours of coverage in 2-3 sentences. Be factual. Do not invent numbers. Label any inference as an estimate. Then give ONE concrete next step for that team, in one sentence, that names the client or the organisation it is for (for example prepare a holding statement for a named client, brief a named spokesperson, or monitor a story that could touch a named client). If no headline names a client, make it about what the organisation should watch or prepare, and say so. Do not promise outcomes.

Headlines:
${list}

Return JSON: { "summary": "...", "action": "..." }`;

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
