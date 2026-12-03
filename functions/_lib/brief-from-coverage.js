// Builds a short, factual brief from a client's recent coverage so a team can go from
// monitored mentions to a draft without copying headlines by hand.
//
// Used by POST /api/draft when the request includes a `coverage` object.
// The brief is advisory only: it summarises what the stored items say, never invents facts.

import { loadClient } from './clientaccess.js';
import { ALL_TIME_DAYS, fetchCandidates, findMentions, parseStored, withClientName } from './watchlist.js';

const MAX_ITEMS = 12;          // enough context without blowing the brief length
const MAX_TITLE = 180;
const DAY = 86400;

function clip(s, n) {
    return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
}

function formatItem(m) {
    const date = new Date(m.publishedAt * 1000).toISOString().slice(0, 10);
    const sent = m.sentiment ? ` [${m.sentiment}]` : '';
    return `- ${date} · ${m.source || 'Unknown'}${sent}: ${clip(m.title, MAX_TITLE)}`;
}

/**
 * coverage = { clientId, days?, from?, to?, itemIds? }
 * Returns { brief, clientName, mentionCount, negativeCount, riskCount } or { error, status }.
 */
export async function buildBriefFromCoverage(env, auth, coverage) {
    if (!coverage || typeof coverage !== 'object') return { error: 'coverage must be an object.', status: 400 };

    const orgId = auth.org.id;
    let client = null;
    let mentions = [];

    if (coverage.clientId) {
        client = await loadClient(env, auth, coverage.clientId, { columns: 'id, name, watchlist' });
        if (!client) return { error: 'Client not found.', status: 404 };

        const days = Math.min(Math.max(Number(coverage.days) || 7, 1), 90);
        const now = Math.floor(Date.now() / 1000);
        const since = now - days * DAY;

        const wl = parseStored(client.watchlist);
        const effective = withClientName(wl, client.name);
        const rows = await fetchCandidates(env.DB, effective, since, orgId);
        mentions = findMentions(rows, effective).mentions;
    } else if (Array.isArray(coverage.itemIds) && coverage.itemIds.length) {
        // Explicit item list (news or social). Limited and scoped to the organisation's reviewed view where possible.
        const ids = coverage.itemIds.slice(0, MAX_ITEMS).map(String);
        if (!ids.length) return { error: 'No item ids.', status: 400 };
        const marks = ids.map(() => '?').join(',');
        const { results } = await env.DB.prepare(
            `SELECT id, title, url, source, published_at AS publishedAt, sentiment, risk FROM items WHERE id IN (${marks}) AND classified = 1 LIMIT ${MAX_ITEMS}`
        ).bind(...ids).all();
        mentions = results.map((r) => ({ ...r, kind: 'news' }));
    } else {
        return { error: 'Provide clientId or itemIds in coverage.', status: 400 };
    }

    if (!mentions.length) {
        return {
            brief: client
                ? `No recent mentions found for ${client.name}. Write a general brief or widen the window.`
                : 'No matching items found.',
            clientName: client?.name || null,
            mentionCount: 0,
            negativeCount: 0,
            riskCount: 0,
        };
    }

    // Prefer negative / risk-flagged items first so the brief surfaces what needs a response.
    const sorted = [...mentions].sort((a, b) => {
        const score = (m) => (m.sentiment === 'Negative' ? 2 : 0) + (m.risk && m.risk !== 'none' ? 1 : 0);
        return score(b) - score(a) || b.publishedAt - a.publishedAt;
    }).slice(0, MAX_ITEMS);

    const negativeCount = sorted.filter((m) => m.sentiment === 'Negative').length;
    const riskCount = sorted.filter((m) => m.risk && m.risk !== 'none').length;

    const lines = [
        client ? `Coverage brief for ${client.name}` : 'Coverage brief',
        `Period contains ${mentions.length} mention(s). Showing the ${sorted.length} most relevant (negative and risk-flagged first).`,
        '',
        ...sorted.map(formatItem),
        '',
        'Write a clear, factual response or campaign note based only on the above. Do not invent numbers, quotes or outcomes. If a holding statement is needed, keep it calm and non-committal.',
    ];

    return {
        brief: lines.join('\n').slice(0, 1800),
        clientName: client?.name || null,
        mentionCount: mentions.length,
        negativeCount,
        riskCount,
    };
}
