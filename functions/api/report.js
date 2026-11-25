import { AUDIENCES, json } from '../_lib/intel.js';
import { loadClient } from '../_lib/clientaccess.js';
import { computeObjective } from '../_lib/measure.js';
import { outreachSummary } from './pitches.js';
import { ALL_TIME_DAYS, analyze, fetchCandidates, parseStored } from '../_lib/watchlist.js';
import { buildChain, loadIndicators } from '../_lib/indicators.js';
import { reviewSummary } from '../_lib/tags.js';

const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);

/** What the platform measures itself for the evaluation chain: activities (pitching), outputs (coverage) and out-takes (tone). */
function derivedItems({ outreach, mentions, news, social, sources, sentiment, netSentiment, shareOfVoice }) {
    const tagged = sentiment.Positive + sentiment.Neutral + sentiment.Negative;
    return {
        activities: [
            { label: 'Pitches sent', value: outreach.sent, unit: '' },
            { label: 'Pitches that earned coverage', value: outreach.byStatus.Covered, unit: '' },
            { label: 'Follow-ups overdue', value: outreach.followupsDue, unit: '' },
        ],
        outputs: [
            { label: 'Mentions', value: mentions, unit: '', note: `${news} news, ${social} social` },
            { label: 'Sources', value: sources, unit: '' },
            ...(shareOfVoice && shareOfVoice.length > 1 && shareOfVoice[0].share !== null ? [{ label: 'Share of voice', value: shareOfVoice[0].share, unit: '%', note: 'against the named competitors' }] : []),
        ],
        outtakes: [
            { label: 'Net sentiment', value: netSentiment, unit: '', note: tagged ? `${tagged} tagged mentions` : 'no tagged mentions yet' },
            { label: 'Positive share', value: pct(sentiment.Positive, tagged), unit: '%' },
        ],
    };
}

// GET /api/report?days=30[&clientId=...]
// Barcelona Principle 6: report outputs, outcomes and impact. No advertising value equivalents (AVEs) anywhere.
// Without clientId this covers all stored coverage and the organisation-level objectives and indicators. With a clientId it covers
// that client's own mentions (its watchlist, with this organisation's reviewed tags applied) and its objectives and indicators.
// `chain` lays the result out as the AMEC evaluation chain; every item says whether it was measured or entered by a person.
export async function onRequestGet({ request, env, data }) {
    if (!env.DB) return json({ error: 'Missing D1 (DB) binding.' }, 500);
    const orgId = data.auth.org.id;
    const u = new URL(request.url);
    const days = Math.min(Math.max(parseInt(u.searchParams.get('days') || '30', 10) || 30, 1), ALL_TIME_DAYS); // up to all time
    const now = Math.floor(Date.now() / 1000);
    const since = now - days * 86400;
    const clientId = u.searchParams.get('clientId') || null;

    let client = null;
    if (clientId) {
        client = await loadClient(env, data.auth, clientId, { columns: 'id, name, watchlist' });
        if (!client) return json({ error: 'Not found.' }, 404);
    }

    const objRows = await env.DB.prepare(`SELECT * FROM objectives WHERE org_id = ? AND ${clientId ? 'client_id = ?' : 'client_id IS NULL'} ORDER BY created_at DESC`)
        .bind(...(clientId ? [orgId, clientId] : [orgId])).all().then((r) => r.results);
    const objectives = await Promise.all(objRows.map(async (o) => ({ ...o, ...(await computeObjective(env.DB, o)) })));
    const [outreach, indicators, tagReview] = await Promise.all([
        outreachSummary(env.DB, orgId, since, clientId),
        loadIndicators(env.DB, orgId, clientId, { now }),
        reviewSummary(env.DB, orgId),
    ]);
    const impact = { objectives, met: objectives.filter((o) => o.status === 'Met').length, total: objectives.length };
    const scope = clientId ? { type: 'client', clientId, name: client.name } : { type: 'organisation' };

    // ---- one client ----
    if (clientId) {
        const wl = parseStored(client.watchlist);
        if (!wl) {
            return json({ days, scope, needsWatchlist: true, outreach, impact, indicators, tagReview,
                chain: buildChain({ objectives, indicators, derived: derivedItems({ outreach, mentions: 0, news: 0, social: 0, sources: 0, sentiment: { Positive: 0, Neutral: 0, Negative: 0 }, netSentiment: null }) }) }, 200, { 'Cache-Control': 'no-store' });
        }
        const rows = await fetchCandidates(env.DB, wl, since, orgId);
        const cov = analyze(rows, wl, { days, now, latest: 0 });
        const mix = { Positive: cov.sentiment.Positive, Neutral: cov.sentiment.Neutral, Negative: cov.sentiment.Negative };
        const sourceCount = cov.topSources.length;
        return json({
            days, scope, outreach,
            outputs: { articles: cov.mentions, sources: sourceCount, bySource: cov.topSources, channels: [...(cov.news ? ['Online news'] : []), ...(cov.social ? ['Social posts'] : [])] },
            outcomes: { sentimentMix: mix, netSentiment: cov.netSentiment, byAudience: cov.byAudience },
            impact, indicators, tagReview,
            dataQuality: { total: cov.mentions, tagged: cov.tagged, withAudience: cov.byAudience.reduce((s, a) => s + a.articles, 0), reviewed: cov.reviewed },
            chain: buildChain({ objectives, indicators, derived: derivedItems({ outreach, mentions: cov.mentions, news: cov.news, social: cov.social, sources: sourceCount, sentiment: mix, netSentiment: cov.netSentiment, shareOfVoice: cov.shareOfVoice }) }),
        }, 200, { 'Cache-Control': 'no-store' });
    }

    // ---- all stored coverage ----
    const q = (sql, ...a) => env.DB.prepare(sql).bind(since, ...a).all().then((r) => r.results);
    const [totals, bySource, bySentiment, byAudience, quality, social] = await Promise.all([
        q('SELECT COUNT(*) AS articles, COUNT(DISTINCT source) AS sources FROM items WHERE published_at >= ?'),
        q('SELECT source, COUNT(*) AS n FROM items WHERE published_at >= ? GROUP BY source ORDER BY n DESC'),
        q("SELECT sentiment, COUNT(*) AS n FROM items WHERE published_at >= ? AND classified = 1 GROUP BY sentiment"),
        q("SELECT audience, sentiment, COUNT(*) AS n FROM items WHERE published_at >= ? AND classified = 1 AND audience IS NOT NULL GROUP BY audience, sentiment"),
        q('SELECT SUM(classified) AS tagged, COUNT(*) AS total, SUM(CASE WHEN audience IS NOT NULL THEN 1 ELSE 0 END) AS withAudience FROM items WHERE published_at >= ?'),
        q('SELECT channel, COUNT(*) AS n FROM social_posts WHERE published_at >= ? GROUP BY channel'),
    ]);
    const channels = ['Online news', ...social.filter((s) => s.n > 0).map((s) => (s.channel === 'youtube' ? 'YouTube comments' : 'Reddit'))];
    const mix = Object.fromEntries(['Positive', 'Neutral', 'Negative'].map((s) => [s, (bySentiment.find((r) => r.sentiment === s) || {}).n || 0]));
    const tagged = mix.Positive + mix.Neutral + mix.Negative;
    const netSentiment = tagged ? Math.round(((mix.Positive - mix.Negative) / tagged) * 100) : null;
    const audienceRows = AUDIENCES.map((a) => {
        const rows = byAudience.filter((r) => r.audience === a);
        const n = rows.reduce((s, r) => s + r.n, 0);
        const pos = rows.filter((r) => r.sentiment === 'Positive').reduce((s, r) => s + r.n, 0);
        const neg = rows.filter((r) => r.sentiment === 'Negative').reduce((s, r) => s + r.n, 0);
        return { audience: a, articles: n, netSentiment: n ? Math.round(((pos - neg) / n) * 100) : null };
    }).filter((r) => r.articles);

    return json({
        days, scope, outreach,
        outputs: { articles: totals[0].articles, sources: totals[0].sources, bySource: bySource.slice(0, 8), channels },
        outcomes: { sentimentMix: mix, netSentiment, byAudience: audienceRows },
        impact, indicators, tagReview,
        dataQuality: { total: quality[0].total, tagged: quality[0].tagged || 0, withAudience: quality[0].withAudience || 0 },
        chain: buildChain({ objectives, indicators, derived: derivedItems({ outreach, mentions: totals[0].articles, news: totals[0].articles, social: social.reduce((s, x) => s + x.n, 0), sources: totals[0].sources, sentiment: mix, netSentiment }) }),
    }, 200, { 'Cache-Control': 'no-store' });
}
