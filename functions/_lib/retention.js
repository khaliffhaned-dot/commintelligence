// Removes data that has outlived its purpose. Runs from the daily backup job, AFTER the day's backup, so anything removed is already in it.
//
//   failed_jobs       30 days     (a failed queue job is only useful while someone might look at it)
//   vision_analyses   180 days
//   audit_log         400 days    (the existing policy, also enforced at sign-in; kept rather than shortened to a year, see audit.js)
//   items (news)      OFF unless RETENTION_ITEMS_DAYS is set (at least 30). The news archive is shared by every organisation, and Client
//                     Coverage's "all time" view and the three-year history load are features people use on purpose: deleting articles at
//                     90 days would silently remove what they loaded. It is a platform-wide choice, not a per-organisation one.
import { RETENTION_DAYS as AUDIT_DAYS } from './audit.js';

export const RETENTION = { webhookDeliveriesDays: 30, failedJobsDays: 30, visionAnalysesDays: 180, auditLogDays: AUDIT_DAYS };
export const MIN_ITEM_RETENTION_DAYS = 30; // a typo such as 1 must not be able to empty the archive
const BATCH = 500;
const MAX_LOOPS = 40; // at most 20,000 rows per table per run; the next run continues
const IN_LIMIT = 90;  // D1 allows 100 bound values per statement

/** Deletes matching rows a batch at a time, so one run cannot hold the database for long. Returns how many went. */
async function deleteInBatches(env, table, idColumn, where, args) {
    let total = 0;
    for (let i = 0; i < MAX_LOOPS; i++) {
        const r = await env.DB.prepare(`DELETE FROM ${table} WHERE ${idColumn} IN (SELECT ${idColumn} FROM ${table} WHERE ${where} LIMIT ${BATCH})`).bind(...args).run();
        const n = (r && r.meta && r.meta.changes) || 0;
        total += n;
        if (n < BATCH) break;
    }
    return total;
}

/** News older than `days`: the rows, their search vectors, and any organisation's review of them. */
async function pruneItems(env, days, nowSeconds) {
    const cutoff = nowSeconds - days * 86400;
    let deleted = 0;
    for (let i = 0; i < MAX_LOOPS; i++) {
        const { results } = await env.DB.prepare('SELECT id FROM items WHERE published_at < ? ORDER BY published_at LIMIT ?').bind(cutoff, BATCH).all();
        if (!results.length) break;
        const ids = results.map((r) => r.id);
        // Vectors first: if this fails the rows stay, so nothing is left in the index pointing at a deleted article.
        if (env.VECTORIZE && typeof env.VECTORIZE.deleteByIds === 'function') await env.VECTORIZE.deleteByIds(ids);
        const stmts = [];
        for (let j = 0; j < ids.length; j += IN_LIMIT) {
            const chunk = ids.slice(j, j + IN_LIMIT), marks = chunk.map(() => '?').join(',');
            stmts.push(env.DB.prepare(`DELETE FROM tag_reviews WHERE item_kind = 'news' AND item_id IN (${marks})`).bind(...chunk));
            stmts.push(env.DB.prepare(`DELETE FROM items WHERE id IN (${marks})`).bind(...chunk));
        }
        await env.DB.batch(stmts);
        deleted += ids.length;
        if (ids.length < BATCH) break;
    }
    return deleted;
}

/** Runs every rule. `now` is injectable for tests. Returns what was removed. */
export async function runRetention(env, { now = Date.now() } = {}) {
    const nowSeconds = Math.floor(now / 1000);
    const iso = (days) => new Date(now - days * 86400000).toISOString();
    const out = {};
    out.webhookDeliveries = await deleteInBatches(env, 'webhook_deliveries', 'id', "created_at < ? AND status <> 'retrying'", [nowSeconds - RETENTION.webhookDeliveriesDays * 86400]);
    out.failedJobs = await deleteInBatches(env, 'failed_jobs', 'id', 'failed_at < ?', [iso(RETENTION.failedJobsDays)]);
    out.visionAnalyses = await deleteInBatches(env, 'vision_analyses', 'id', 'created_at < ?', [iso(RETENTION.visionAnalysesDays)]);
    out.auditLog = await deleteInBatches(env, 'audit_log', 'id', 'created_at <= ?', [nowSeconds - RETENTION.auditLogDays * 86400]);

    const days = Number(env.RETENTION_ITEMS_DAYS);
    if (Number.isFinite(days) && days >= MIN_ITEM_RETENTION_DAYS) out.items = { enabled: true, days, deleted: await pruneItems(env, days, nowSeconds) };
    else out.items = { enabled: false, note: env.RETENTION_ITEMS_DAYS ? `ignored: must be at least ${MIN_ITEM_RETENTION_DAYS} days` : 'news is kept (RETENTION_ITEMS_DAYS is not set)' };
    return out;
}
