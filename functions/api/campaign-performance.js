import { json } from '../_lib/intel.js';
import { loadClient } from '../_lib/clientaccess.js';
import { allowAttempt } from '../_lib/auth.js';
import { comparePeriods, DAY, parseStored, withClientName, ymd } from '../_lib/marketing.js';

// GET /api/campaign-performance?id=<campaign>  -> how coverage of the campaign's client moved during the campaign, against the equal period before it,
// plus what the content plan holds for it. Coverage is the stored archive, so this shows earned media and sentiment, not platform analytics.
export async function onRequestGet({ request, env, data }) {
    const u = new URL(request.url), orgId = data.auth.org.id;
    const id = u.searchParams.get('id') || '';
    const camp = await env.DB.prepare('SELECT id, name, status, client_id AS clientId, starts_on AS startsOn, ends_on AS endsOn FROM campaigns WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!camp) return json({ error: 'Campaign not found.' }, 404);
    if (!camp.clientId) return json({ error: 'Link this campaign to a client to measure it.' }, 409);
    const client = await loadClient(env, data.auth, camp.clientId, { columns: 'id, name, industry, watchlist' });
    if (!client) return json({ error: 'Client not found.' }, 404);
    const today = ymd(Math.floor(Date.now() / 1000));
    const from = camp.startsOn || null;
    if (!from) return json({ error: 'Give the campaign a start date to measure it.' }, 409);
    if (from > today) return json({ error: 'This campaign has not started yet.' }, 409);
    const to = camp.endsOn && camp.endsOn < today ? camp.endsOn : today;
    if (Math.round((Date.parse(to) - Date.parse(from)) / (DAY * 1000)) > 365) return json({ error: 'Campaigns longer than a year cannot be measured here.' }, 409);
    if (!(await allowAttempt(env, `mkt:${orgId}`, 200, 3600))) return json({ error: 'Too many requests. Try again shortly.' }, 429);
    const wl = withClientName(parseStored(client.watchlist), client.name);
    const perf = await comparePeriods(env.DB, { wl, orgId, from, to });
    const { results } = await env.DB.prepare('SELECT status, channel, COUNT(*) AS n FROM content_plan WHERE org_id = ? AND campaign_id = ? GROUP BY status, channel').bind(orgId, id).all();
    const plan = { total: 0, byStatus: {}, byChannel: {} };
    for (const r of results) { plan.total += r.n; plan.byStatus[r.status] = (plan.byStatus[r.status] || 0) + r.n; plan.byChannel[r.channel] = (plan.byChannel[r.channel] || 0) + r.n; }
    const c = perf.coverage;
    return json({
        campaign: { id: camp.id, name: camp.name, status: camp.status }, client: { id: client.id, name: client.name }, from, to, previous: perf.previous,
        mentions: c.mentions, before: perf.before.mentions, sentiment: c.sentiment, netSentiment: c.netSentiment, beforeNet: perf.before.netSentiment,
        delta: perf.delta, byDay: c.byDay, topSources: c.topSources, shareOfVoice: c.shareOfVoice, latest: c.latest.slice(0, 10), truncated: perf.truncated, plan,
    }, 200, { 'Cache-Control': 'no-store' });
}
