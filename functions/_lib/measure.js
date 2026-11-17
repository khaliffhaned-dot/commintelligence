// Metric computation for Barcelona-Principles-style objectives. Everything is derived from stored, tagged coverage.
import { fetchCandidates, findMentions, parseStored } from './watchlist.js';

/** Counts coverage matching an objective's filters over its window, plus the denominator for share of voice. */
export async function computeObjective(db, obj) {
    if (obj.client_id) return computeClientObjective(db, obj);
    const since = Math.floor(Date.now() / 1000) - obj.days * 86400;
    const where = ['published_at >= ?', 'classified = 1'];
    const args = [since];
    if (obj.sector) { where.push('sector = ?'); args.push(obj.sector); }
    if (obj.audience) { where.push('audience = ?'); args.push(obj.audience); }

    const row = await db.prepare(
        `SELECT COUNT(*) AS n,
                SUM(CASE WHEN sentiment = 'Positive' THEN 1 ELSE 0 END) AS pos,
                SUM(CASE WHEN sentiment = 'Negative' THEN 1 ELSE 0 END) AS neg
         FROM items WHERE ${where.join(' AND ')}`,
    ).bind(...args).first();
    const n = row.n || 0, pos = row.pos || 0, neg = row.neg || 0;

    // Share of voice: matching coverage vs all tagged coverage in the window.
    let denominator = n;
    if (obj.metric === 'share_of_voice') {
        const d = await db.prepare('SELECT COUNT(*) AS n FROM items WHERE published_at >= ? AND classified = 1').bind(since).first();
        denominator = d.n || 0;
    }
    return finish(obj, n, pos, neg, obj.metric === 'share_of_voice' ? (n > 0 && denominator ? (n / denominator) * 100 : null) : undefined);
}

/**
 * An objective for one client: measured on that client's own mentions (from its watchlist), with this organisation's reviewed
 * tags applied. Share of voice here is the client's share of mentions among the client and its named competitors.
 */
async function computeClientObjective(db, obj) {
    const client = await db.prepare('SELECT watchlist FROM clients WHERE id = ? AND org_id = ?').bind(obj.client_id, obj.org_id).first();
    const wl = client && parseStored(client.watchlist);
    if (!wl) return { value: null, sampleSize: 0, status: 'No data', note: 'This client has no watchlist, so there is nothing to measure yet.' };

    const since = Math.floor(Date.now() / 1000) - obj.days * 86400;
    const rows = await fetchCandidates(db, wl, since, obj.org_id);
    const { mentions, competitors } = findMentions(rows, wl);
    const scoped = mentions.filter((m) => (!obj.sector || m.sector === obj.sector) && (!obj.audience || m.audience === obj.audience));
    const tagged = scoped.filter((m) => ['Positive', 'Neutral', 'Negative'].includes(m.sentiment));
    const pos = tagged.filter((m) => m.sentiment === 'Positive').length, neg = tagged.filter((m) => m.sentiment === 'Negative').length;

    let sov;
    let note;
    if (obj.metric === 'share_of_voice') {
        const rivals = competitors.reduce((s, c) => s + c.mentions, 0);
        if (!competitors.length) { sov = null; note = 'Add competitors to the client\'s watchlist to measure share of voice.'; }
        else sov = scoped.length + rivals ? (scoped.length / (scoped.length + rivals)) * 100 : null;
    }
    // Sentiment-based metrics use only tagged mentions; volume counts every mention.
    const r = finish(obj, obj.metric === 'volume' || obj.metric === 'share_of_voice' ? scoped.length : tagged.length, pos, neg, sov);
    return note ? { ...r, note } : r;
}

function finish(obj, n, pos, neg, sov) {
    let value = null;
    if (obj.metric === 'volume') value = n;
    else if (obj.metric === 'share_of_voice') value = sov === undefined ? null : sov;
    else if (n > 0) {
        if (obj.metric === 'positive_share') value = (pos / n) * 100;
        else if (obj.metric === 'negative_share') value = (neg / n) * 100;
        else if (obj.metric === 'net_sentiment') value = ((pos - neg) / n) * 100;
    }
    if (value !== null) value = Math.round(value * 10) / 10;
    return { value, sampleSize: n, status: statusFor(obj, value) };
}

export function statusFor(obj, value) {
    if (value === null) return 'No data';
    const slack = Math.max(Math.abs(obj.target) * 0.3, 5);
    if (obj.comparator === 'atleast') return value >= obj.target ? 'Met' : value >= obj.target - slack ? 'On track' : 'Behind';
    return value <= obj.target ? 'Met' : value <= obj.target + slack ? 'On track' : 'Behind';
}
