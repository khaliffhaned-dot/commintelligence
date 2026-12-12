// Marketing features built on the coverage engine: period comparison, competitor board, and a grounded audience and ideas brief.
// Everything here reads stored coverage. Nothing is posted anywhere, and every figure comes from the stored archive, not the model.
import { runAIRaw } from './airun.js';
import { extractJson } from './intel.js';
import { MODELS } from './assistant.js';
import { analyze, compile, fetchCandidates, findMentions, parseStored, summarize, withClientName } from './watchlist.js';

export const CHANNELS = ['facebook', 'instagram', 'tiktok', 'x', 'linkedin', 'youtube', 'whatsapp', 'press', 'email', 'other'];
export const PLAN_STATUSES = ['idea', 'drafting', 'ready', 'posted'];
export const DAY = 86400;
export const ymd = (t) => new Date(t * 1000).toISOString().slice(0, 10);
export const dayStart = (s) => Math.floor(Date.parse(s + 'T00:00:00Z') / 1000);

const pct = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);

/** Current period against the equal-length period before it. `from` and `to` are inclusive YYYY-MM-DD. */
export async function comparePeriods(db, { wl, orgId, from, to }) {
    const since = dayStart(from), until = dayStart(to) + DAY, len = until - since;
    const [cur, prev] = [await fetchCandidates(db, wl, since, orgId, until), await fetchCandidates(db, wl, since - len, orgId, since)];
    const days = Math.max(1, Math.round(len / DAY));
    const coverage = analyze(cur, wl, { days, windowStart: since, windowEnd: until - 1 });
    const before = summarize(prev, wl);
    const truncated = !!(cur.truncated || prev.truncated);
    return {
        from, to, previous: { from: ymd(since - len), to: ymd(since - 1) }, truncated, coverage, before,
        delta: { mentions: pct(coverage.mentions, before.mentions), net: coverage.netSentiment !== null && before.netSentiment !== null ? coverage.netSentiment - before.netSentiment : null },
    };
}

/** Each rival against the client: mentions, share, sentiment, outlets, headlines. Rivals come from the saved watchlist (max 5). */
export function competitorBoard(rows, wl) {
    const c = compile(wl);
    const own = findMentions(rows, wl).mentions;
    const tally = (list) => {
        const s = { Positive: 0, Neutral: 0, Negative: 0 }, src = new Map();
        for (const m of list) { if (s[m.sentiment] !== undefined) s[m.sentiment]++; src.set(m.source, (src.get(m.source) || 0) + 1); }
        const tagged = s.Positive + s.Neutral + s.Negative;
        return { mentions: list.length, sentiment: s, tagged, netSentiment: tagged ? Math.round(((s.Positive - s.Negative) / tagged) * 100) : null, topSources: [...src.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([source, n]) => ({ source, n })) };
    };
    const rivals = c.competitors.map((x) => {
        const list = x.re ? rows.filter((r) => x.re.test(r.title)) : [];
        const byDay = new Map(); for (const m of list) { const d = ymd(m.publishedAt); byDay.set(d, (byDay.get(d) || 0) + 1); }
        return { name: x.name, ...tally(list), headlines: list.slice(0, 5).map((m) => ({ title: String(m.title).slice(0, 200), url: m.url, source: m.source, publishedAt: m.publishedAt, sentiment: m.sentiment || null })), byDay: [...byDay.entries()].sort().map(([day, n]) => ({ day, n })) };
    });
    const client = tally(own);
    const total = client.mentions + rivals.reduce((s, r) => s + r.mentions, 0);
    const share = (n) => (total ? Math.round((n / total) * 1000) / 10 : null);
    client.share = share(client.mentions);
    for (const r of rivals) r.share = share(r.mentions);
    const gaps = rivals.filter((r) => r.mentions > client.mentions).map((r) => r.name);
    return { client, rivals, total, outpacing: gaps, truncated: !!rows.truncated };
}

export const BRIEF_SYSTEM = [
    'You are a senior marketing strategist for a Malaysian communications agency.',
    'You are given REAL coverage figures and headlines for one client. Use only them. Do not invent numbers, outlets, audiences or quotes.',
    'Anything you infer about audiences or what might work is an ESTIMATE and must say so.',
    'Return ONLY JSON: {"summary":string,"audiences":[{"name":string,"why":string,"channels":[string],"confidence":"low|medium|high"}],"messages":[string],"hooks":[string],',
    '"contentIdeas":[{"title":string,"channel":string,"format":string,"angle":string,"basedOn":string}],"risks":[string],"avoid":[string],"nextSteps":[string]}.',
    'Give 3 to 5 audiences, 3 to 5 messages, 5 hooks, 6 to 8 content ideas (each basedOn names a real headline or figure from the data), and 3 risks.',
    'Channels must be one of: ' + CHANNELS.join(', ') + '. Write in the language of the question (English).',
].join('\n');

const arr = (v, n, len = 300) => (Array.isArray(v) ? v : []).map((x) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, len)).filter(Boolean).slice(0, n);

/** Clean a model reply into the shape the screen renders, whatever the model sent. */
export function normaliseBrief(o) {
    o = o && typeof o === 'object' ? o : {};
    const conf = (v) => (['low', 'medium', 'high'].includes(String(v).toLowerCase()) ? String(v).toLowerCase() : 'low');
    return {
        summary: String(o.summary || '').trim().slice(0, 900),
        audiences: (Array.isArray(o.audiences) ? o.audiences : []).slice(0, 5).map((a) => ({ name: String(a?.name || '').trim().slice(0, 100), why: String(a?.why || '').trim().slice(0, 400), channels: arr(a?.channels, 4, 20).filter((c) => CHANNELS.includes(c.toLowerCase())).map((c) => c.toLowerCase()), confidence: conf(a?.confidence) })).filter((a) => a.name),
        messages: arr(o.messages, 5), hooks: arr(o.hooks, 6, 200),
        contentIdeas: (Array.isArray(o.contentIdeas) ? o.contentIdeas : []).slice(0, 8).map((i) => ({ title: String(i?.title || '').trim().slice(0, 160), channel: CHANNELS.includes(String(i?.channel).toLowerCase()) ? String(i.channel).toLowerCase() : 'other', format: String(i?.format || '').trim().slice(0, 60), angle: String(i?.angle || '').trim().slice(0, 300), basedOn: String(i?.basedOn || '').trim().slice(0, 200) })).filter((i) => i.title),
        risks: arr(o.risks, 4), avoid: arr(o.avoid, 4), nextSteps: arr(o.nextSteps, 4),
    };
}

/** The coverage facts handed to the model, kept small. */
export function briefFacts({ clientName, industry, days, coverage, board, focus }) {
    return JSON.stringify({
        client: clientName, industry: industry || null, periodDays: days, focus: focus || null,
        mentions: coverage.mentions, sentiment: coverage.sentiment, netSentiment: coverage.netSentiment,
        topOutlets: coverage.topSources.slice(0, 6), audiencesSeen: coverage.byAudience.slice(0, 6),
        rivals: board.rivals.map((r) => ({ name: r.name, mentions: r.mentions, share: r.share, netSentiment: r.netSentiment, headlines: r.headlines.slice(0, 3).map((h) => h.title) })),
        recentHeadlines: coverage.latest.slice(0, 15).map((m) => ({ title: m.title, source: m.source, sentiment: m.sentiment })),
    });
}

export async function writeBrief({ env, orgId, facts, call }) {
    const messages = [{ role: 'system', content: BRIEF_SYSTEM }, { role: 'user', content: facts }];
    for (const model of MODELS) {
        try {
            const reply = call ? await call(model, messages) : (await runAIRaw(env, model, { messages, max_tokens: 3000, temperature: 0.3 }, { task: 'marketing-brief', orgId })).raw;
            const msg = reply && reply.choices && reply.choices[0] && reply.choices[0].message;
            const text = typeof reply === 'string' ? reply : msg ? msg.content : reply && reply.response;
            const obj = text && typeof text === 'object' ? text : extractJson(text);
            const out = normaliseBrief(obj);
            if (out.contentIdeas.length || out.audiences.length) return { brief: out, model };
        } catch { /* try the next model */ }
    }
    return null;
}

export { parseStored, withClientName };
