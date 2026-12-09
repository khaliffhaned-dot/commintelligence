import { json, extractJson } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { route } from '../_lib/ai-router.js';
import { replyOf } from '../_lib/tag-routing.js';

// POST /api/audio-insights { id } -> { chapters: [{ t, title }], quotes: [{ t, text }], talkingPoints: [] }
// Chapters, key quotes and talking points for one stored audio or video clip, written from its transcript by the "text.insights" model.
// A quote is kept only if it appears word for word in the transcript, so the AI cannot invent what a speaker said. It is an AI estimate.
const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export async function onRequestPost({ request, env, data }) {
    if (!env.AI) return json({ error: 'The AI is not available.' }, 503);
    const auth = data.auth, orgId = auth.org.id;
    let b; try { b = await request.json(); } catch { return json({ error: 'Send JSON: { "id": "..." }.' }, 400); }
    const id = String((b && b.id) || '').slice(0, 120);
    if (!id) return json({ error: 'Say which clip.' }, 400);
    const row = await env.DB.prepare('SELECT segments, duration_sec AS durationSec FROM audio_transcripts WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!row) return json({ error: 'Not found.' }, 404);
    let segments = []; try { segments = JSON.parse(row.segments || '[]'); } catch { /* none */ }
    segments = segments.filter((s) => s && s.text);
    if (!segments.length) return json({ error: 'This clip has no transcript to work from.' }, 422);
    if (!(await allowAttempt(env, `ains:${orgId}`, 30, 3600))) return json({ error: 'Too many requests. Try again later.' }, 429);
    const quota = await consume(env, auth, 'ai_request');
    if (!quota.ok) return limitResponse(quota, 'ai_request');

    // Who the clip names: the organisation's own clients found in it, and how they were spoken of, so the next step is about them.
    const { results: ms } = await env.DB.prepare('SELECT entity, sentiment FROM audio_mentions WHERE transcript_id = ? AND org_id = ?').bind(id, orgId).all();
    const byClient = {};
    for (const m of ms || []) { const e = byClient[m.entity] || (byClient[m.entity] = { n: 0, Positive: 0, Neutral: 0, Negative: 0 }); e.n++; e[m.sentiment] = (e[m.sentiment] || 0) + 1; }
    const clientLines = Object.entries(byClient).map(([name, e]) => `${name}: ${e.n} mention${e.n === 1 ? '' : 's'} (${e.Positive} positive, ${e.Neutral} neutral, ${e.Negative} negative)`);
    const orgName = String((auth.org && auth.org.name) || '').slice(0, 80);
    const transcript = segments.map((s) => `[${mmss(Number(s.start) || 0)}] ${String(s.text).slice(0, 400)}`).join('\n').slice(0, 14000);
    const prompt = `You are helping a Malaysian PR team review a broadcast or podcast. Using ONLY the timed transcript below, return JSON:
{"chapters":[{"t":<start seconds>,"title":"<short title>"}] (3 to 8 chapters, in time order),
"quotes":[{"t":<start seconds>,"text":"<an exact sentence from the transcript>"}] (up to 4 quotes a spokesperson or a journalist would want to know about),
"talkingPoints":["<one short point a client should be ready to respond to>"] (up to 4),
"action":"<ONE sentence: the next step for ${orgName || 'the communications team'}, naming the client it is for>"}
Copy quotes word for word. Do not add facts. Do not say whether anything is unlawful.
Organisation: ${orgName || 'not named'}.
Clients named in this clip: ${clientLines.length ? clientLines.join('; ') : "none of the organisation's clients are named"}. The action must name a client from this list when there is one; if there is none, make it about what the organisation should watch or prepare, and say no client is named.

Transcript:
${transcript}`;
    try {
        const { result, model } = await route(env, 'text.insights', { messages: [{ role: 'user', content: prompt }] }, { orgId });
        const raw = replyOf(result);
        let obj = raw && typeof raw === 'object' ? raw : null;
        if (!obj) { try { obj = extractJson(String(raw || '')); } catch { obj = null; } }
        if (!obj) return json({ error: 'The AI did not return insights. Try again.' }, 502);
        const max = Math.max(1, Number(row.durationSec) || 1);
        const whole = norm(segments.map((s) => s.text).join(' '));
        const chapters = (Array.isArray(obj.chapters) ? obj.chapters : []).map((c) => ({ t: Math.min(max, Math.max(0, Math.round(Number(c && c.t) || 0))), title: String((c && c.title) || '').replace(/\s+/g, ' ').trim().slice(0, 80) })).filter((c) => c.title).sort((a, b2) => a.t - b2.t).slice(0, 8);
        const quotes = (Array.isArray(obj.quotes) ? obj.quotes : []).map((q) => ({ t: Math.min(max, Math.max(0, Math.round(Number(q && q.t) || 0))), text: String((q && q.text) || '').replace(/\s+/g, ' ').trim().slice(0, 300) }))
            .filter((q) => q.text.length > 8 && whole.includes(norm(q.text))).slice(0, 4);
        const talkingPoints = (Array.isArray(obj.talkingPoints) ? obj.talkingPoints : []).map((p) => String(p).replace(/\s+/g, ' ').trim().slice(0, 200)).filter(Boolean).slice(0, 4);
        const action = String(obj.action || '').replace(/s+/g, ' ').trim().slice(0, 300);
        return json({ chapters, quotes, talkingPoints, action, clients: Object.keys(byClient), model, note: 'AI estimate from the transcript. Quotes are checked against the transcript word for word.' }, 200, { 'Cache-Control': 'no-store' });
    } catch (e) {
        console.error('audio insights failed', (e && e.message) || e);
        return json({ error: 'The insights could not be written. Try again shortly.' }, 502);
    }
}
