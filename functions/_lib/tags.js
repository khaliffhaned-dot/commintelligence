// Tag review: an organisation can check the AI's sentiment, sector and audience tags and correct them. The reviews do two jobs:
//   1. they measure how accurate the AI tags are (agreement rate), which the methodology page reports;
//   2. they correct that organisation's own client numbers (see fetchCandidates in watchlist.js), never anyone else's.
import { SENTIMENTS, SECTORS, AUDIENCES } from './intel.js';

export const TAG_FIELDS = { sentiment: SENTIMENTS, sector: SECTORS, audience: AUDIENCES };
export const KINDS = { news: { table: 'items', col: 'id' }, social: { table: 'social_posts', col: 'id' } };

/** Wilson score interval for a proportion, as percentages. Honest about small samples: few reviews give a wide range. */
export function wilson(agree, n, z = 1.96) {
    if (!n) return { rate: null, low: null, high: null };
    const p = agree / n, z2 = z * z, denom = 1 + z2 / n;
    const centre = (p + z2 / (2 * n)) / denom;
    const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
    const pct = (x) => Math.round(Math.min(1, Math.max(0, x)) * 1000) / 10;
    return { rate: pct(p), low: pct(centre - half), high: pct(centre + half) };
}

/** Agreement between the AI's tags and this organisation's reviews, per field. */
export async function reviewSummary(db, orgId) {
    const { results } = await db.prepare(
        `SELECT field, COUNT(*) AS n, SUM(CASE WHEN COALESCE(ai_value, '') = reviewer_value THEN 1 ELSE 0 END) AS agree
         FROM tag_reviews WHERE org_id = ? GROUP BY field`,
    ).bind(orgId).all();
    const out = {};
    for (const f of Object.keys(TAG_FIELDS)) {
        const r = results.find((x) => x.field === f) || { n: 0, agree: 0 };
        out[f] = { reviewed: r.n, agreed: r.agree || 0, corrected: r.n - (r.agree || 0), ...wilson(r.agree || 0, r.n) };
    }
    return out;
}
