// Snapshots of the critical D1 tables, written to R2 as compressed JSON: backups/YYYY-MM-DD/<table>.json.gz and a manifest.json.
// This is a portable, inspectable copy for audit and disaster recovery. It is NOT a full-fidelity restore: D1's own Time Travel
// (point-in-time recovery) is that. The difference is deliberate, see the columns each table is allowed to export below.
import { audit } from './audit.js';
import { track } from './metrics.js';

/**
 * What is backed up. A table with `columns` exports ONLY those: `users` holds password hashes, salts and encrypted two-step secrets, and a
 * plain JSON file in object storage must never be a credential dump. Anything not listed here is not exported, so a new secret column added
 * to users later stays out until someone decides otherwise (tests/backup.test.js fails if one of the secrets below appears).
 */
export const BACKUP_TABLES = [
    { table: 'items' },        // the shared news archive
    { table: 'orgs' },         // the organisations (tenants)
    { table: 'memberships' },  // who belongs to which organisation
    { table: 'users', columns: ['id', 'email', 'name', 'created_at', 'email_verified_at', 'hash_version', 'totp_enabled_at', 'platform_admin'] },
    { table: 'audit_log' },
    { table: 'vision_analyses' },
];
/** Columns that must never appear in a backup file. Checked by the tests against real data. */
export const NEVER_EXPORTED = ['password_hash', 'salt', 'totp_secret_enc', 'totp_last_step', 'token_hash', 'pairing_code'];

export const BACKUP_KEEP_DAYS = 30;
const DEFAULT_PART_ROWS = 5000;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

async function gzip(text) {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function sha256Hex(bytes) {
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Writes one table. Pages by rowid so memory stays bounded however large the table is. Returns { rows, parts: [{ key, rows, bytes, sha256 }] }. */
async function exportTable(env, prefix, spec, partRows) {
    const cols = spec.columns ? spec.columns.join(', ') : '*';
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${spec.table}`).first()).n;
    const multi = total > partRows;
    const parts = [];
    let after = 0, written = 0;
    for (let n = 1; ; n++) {
        const { results } = await env.DB.prepare(`SELECT rowid AS _rid, ${cols} FROM ${spec.table} WHERE rowid > ? ORDER BY rowid LIMIT ?`).bind(after, partRows).all();
        if (!results.length && n > 1) break;
        const rows = results.map(({ _rid, ...rest }) => rest);
        if (results.length) after = results[results.length - 1]._rid;
        const bytes = await gzip(JSON.stringify(rows));
        const key = `${prefix}${spec.table}${multi ? `.part-${String(n).padStart(4, '0')}` : ''}.json.gz`;
        await env.REPORTS.put(key, bytes, { httpMetadata: { contentType: 'application/gzip' }, customMetadata: { rows: String(rows.length) } });
        parts.push({ key, rows: rows.length, bytes: bytes.length, sha256: await sha256Hex(bytes) });
        written += rows.length;
        if (results.length < partRows) break;
    }
    return { rows: written, parts };
}

/**
 * Takes today's backup (UTC date). The manifest is written LAST, so its presence means the backup is complete; a run that died part way
 * leaves no manifest and is simply redone. One backup per day unless `force`. Throws if storage is missing or a write fails.
 */
export async function runBackup(env, { now = Date.now(), force = false } = {}) {
    if (!env.REPORTS) throw new Error('Report storage (R2) is not configured.');
    const date = dayOf(now);
    const prefix = `backups/${date}/`;
    if (!force && (await env.REPORTS.head(`${prefix}manifest.json`))) return { ok: true, skipped: true, date };

    const partRows = Number(env.BACKUP_PART_ROWS) || DEFAULT_PART_ROWS;
    const tables = {};
    for (const spec of BACKUP_TABLES) tables[spec.table] = await exportTable(env, prefix, spec, partRows);
    const manifest = {
        date, createdAt: new Date(now).toISOString(), format: 'prvail-backup-v1',
        note: 'Credentials are not exported. Restore accounts from D1 Time Travel, or have people reset their passwords.',
        withheldColumns: Object.fromEntries(BACKUP_TABLES.filter((t) => t.columns).map((t) => [t.table, 'all except: ' + t.columns.join(', ')])),
        tables,
    };
    await env.REPORTS.put(`${prefix}manifest.json`, JSON.stringify(manifest, null, 2), { httpMetadata: { contentType: 'application/json' } });
    const rows = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.rows]));
    const bytes = Object.values(tables).reduce((s, t) => s + t.parts.reduce((x, p) => x + p.bytes, 0), 0);
    track(env, 'backup', ['completed'], [bytes, ...Object.values(rows)]);
    await audit(env, { orgId: 'system', actor: 'backup', action: 'backup.completed', target: date, detail: Object.entries(rows).map(([k, v]) => `${k} ${v}`).join(' · ') });
    return { ok: true, date, rows, bytes };
}

/**
 * Removes backups older than `keepDays` (a backup dated `keepDays` or more days ago goes). Call it only after today's backup succeeded:
 * if backups are failing, the last good ones must be kept, not eaten. Returns the dates removed.
 */
export async function pruneBackups(env, { now = Date.now(), keepDays = BACKUP_KEEP_DAYS } = {}) {
    if (!env.REPORTS) return [];
    const cutoff = dayOf(now - keepDays * 86400000); // a date <= this is too old
    const removed = [];
    let cursor;
    do {
        const listed = await env.REPORTS.list({ prefix: 'backups/', delimiter: '/', cursor });
        for (const p of listed.delimitedPrefixes || []) {
            const date = (/^backups\/(\d{4}-\d{2}-\d{2})\/$/.exec(p) || [])[1];
            if (!date || date > cutoff) continue;
            for (let i = 0; i < 100; i++) { // a backup is a handful of files; the cap only stops a runaway loop
                const objs = await env.REPORTS.list({ prefix: p, limit: 500 });
                if (!objs.objects.length) break;
                await env.REPORTS.delete(objs.objects.map((o) => o.key));
                if (!objs.truncated) break;
            }
            removed.push(date);
        }
        cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);
    return removed.sort();
}
