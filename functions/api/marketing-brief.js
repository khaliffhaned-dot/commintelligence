import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { loadClient } from '../_lib/clientaccess.js';
import { analyze, fetchCandidates } from '../_lib/watchlist.js';
import { briefFacts, competitorBoard, CHANNELS, DAY, parseStored, withClientName, writeBrief } from '../_lib/marketing.js';
import { runAIRaw } from '../_lib/airun.js';
import { MODELS } from '../_lib/assistant.js';

// POST /api/marketing-brief { clientId, days?, focus? }                        -> audiences, messages, hooks and content ideas grounded in the client's real coverage
// POST /api/marketing-brief { clientId, caption: { title, channel?, angle? } } -> a draft caption (a draft to edit; nothing is posted)
// Each call is one AI request. Anything about audiences is an estimate and the screen says so.
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

async function draftCaption({ env, orgId, client, cap }) {
    const system = `You write social captions for a Malaysian communications agency. Write ONE caption for the channel given, in the client's voice, no invented facts, no hashtags unless natural (max 3). Return ONLY JSON {"caption": string}.`;
    const user = JSON.stringify({ client: client.name, industry: client.industry || null, title: clip(cap.title, 200), channel: CHANNELS.includes(cap.channel) ? cap.channel : 'other', angle: clip(cap.angle, 300) });
    for (const model of MODELS) {
        try {
            const r = (await runAIRaw(env, model, { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: 500, temperature: 0.6 }, { task: 'marketing-caption', orgId })).raw;
            const msg = r && r.choices && r.choices[0] && r.choices[0].message;
            const text = typeof r === 'string' ? r : msg ? msg.content : r && r.response;
            const m = /"caption"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(String(text));
            const out = m ? JSON.parse('"' + m[1] + '"') : (typeof text === 'object' && text ? text.caption : null);
            if (out && String(out).trim()) return String(out).trim().slice(0, 1500);
        } catch { /* next model */ }
    }
    return null;
}

export async function onRequestPost({ request, env, data }) {
    if (!env.AI) return json({ error: 'AI is not available right now.' }, 503);
    let b; try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const client = await loadClient(env, data.auth, String(b.clientId || '').slice(0, 80), { columns: 'id, name, industry, watchlist' });
    if (!client) return json({ error: 'Choose a client first.' }, 404);
    if (!(await allowAttempt(env, `mktai:${data.auth.user.id}`, 20, 3600))) return json({ error: 'You have used the marketing assistant 20 times in the last hour. Try again shortly.' }, 429);
    if (b.caption && typeof b.caption === 'object') {
        if (!clip(b.caption.title, 200)) return json({ error: 'Give the post a title first.' }, 400);
        const quota = await consume(env, data.auth, 'ai_request');
        if (!quota.ok) return limitResponse(quota, 'ai_request');
        const caption = await draftCaption({ env, orgId, client, cap: b.caption });
        return caption ? json({ caption }) : json({ error: 'A caption could not be drafted just now. Try again.' }, 502);
    }
    const days = Math.min(Math.max(parseInt(b.days, 10) || 30, 7), 180);
    const wl = withClientName(parseStored(client.watchlist), client.name);
    const now = Math.floor(Date.now() / 1000);
    const rows = await fetchCandidates(env.DB, wl, now - days * DAY, orgId, null);
    const coverage = analyze(rows, wl, { days, now });
    if (!coverage.mentions) return json({ error: `No stored coverage of ${client.name} in the last ${days} days, so there is nothing to ground a brief in. Widen the period or add watchlist terms.` }, 422);
    const quota = await consume(env, data.auth, 'ai_request');
    if (!quota.ok) return limitResponse(quota, 'ai_request');
    const facts = briefFacts({ clientName: client.name, industry: client.industry, days, coverage, board: competitorBoard(rows, wl), focus: clip(b.focus, 300) });
    const out = await writeBrief({ env, orgId, facts });
    if (!out) return json({ error: 'The brief could not be written just now. Try again in a moment.' }, 502);
    return json({ ...out, client: { id: client.id, name: client.name }, days, basedOn: { mentions: coverage.mentions, netSentiment: coverage.netSentiment }, estimate: true, generatedAt: now }, 200, { 'Cache-Control': 'no-store' });
}
