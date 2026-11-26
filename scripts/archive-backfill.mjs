// One-off backfill of the coverage archive: streams the tagged articles already in D1 (`items`, shared coverage) to the Basin Pipelines
// stream, a page at a time, in id order so it can be stopped and resumed. See docs/COVERAGE-ARCHIVE.md.
//
// It is a DRY RUN unless --send is given: it then only reads D1 and prints how many rows it would send and one sample record.
//
//   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... D1_DATABASE_ID=... \
//     node scripts/archive-backfill.mjs [--send] [--after <id>] [--page 500] [--limit <n>] [--pause 250]
//   With --send it also needs COVERAGE_STREAM_URL (the stream's HTTP ingest address) and, if the stream requires it, COVERAGE_STREAM_TOKEN.
//
// The API token needs D1 Read only. Nothing is written to D1. The last id sent is printed after every page: pass it to --after to resume.
// Rows sent twice (a resumed page) are harmless: the archive queries count DISTINCT ids.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toRecord, sendRecords } from '../functions/_lib/archive.js';

export const PAGE_SQL = 'SELECT id, url, title, source, published_at, fetched_at, sector, sentiment, audience, party FROM items WHERE classified = 1 AND id > ? ORDER BY id LIMIT ?';

export function parseArgs(argv) {
    const o = { send: false, after: '', page: 500, limit: Infinity, pause: 250 };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--send') o.send = true;
        else if (a === '--dry-run') o.send = false;
        else if (a === '--after') o.after = String(argv[++i] || '');
        else if (a === '--page') o.page = Math.min(Math.max(parseInt(argv[++i], 10) || 500, 1), 1000);
        else if (a === '--limit') o.limit = Math.max(parseInt(argv[++i], 10) || 0, 0) || Infinity;
        else if (a === '--pause') o.pause = Math.max(parseInt(argv[++i], 10) || 0, 0);
        else throw new Error(`Unknown option ${a}`);
    }
    return o;
}

/** Reads one page from D1 over the Cloudflare REST API. */
export function d1Reader({ accountId, databaseId, token, fetchFn = fetch }) {
    return async (after, size) => {
        const res = await fetchFn(`https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`, {
            method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ sql: PAGE_SQL, params: [after, size] }),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok || !body || !body.success) throw new Error(`D1 read failed: HTTP ${res.status} ${JSON.stringify(body && body.errors).slice(0, 200)}`);
        return (body.result && body.result[0] && body.result[0].results) || [];
    };
}

/**
 * The loop, with reading and sending injected so it can be tested. Returns { read, sent, lastId, pages, sample }.
 * In a dry run `send` is never called.
 */
export async function backfill({ readPage, send, dryRun = true, after = '', page = 500, limit = Infinity, pause = 0, log = console.log, now = Math.floor(Date.now() / 1000) }) {
    let lastId = after, read = 0, sent = 0, pages = 0, sample = null;
    while (read < limit) {
        const rows = await readPage(lastId, Math.min(page, limit - read));
        if (!rows.length) break;
        pages++;
        read += rows.length;
        const records = rows.map((r) => toRecord(r, now));
        sample ??= records[0];
        if (!dryRun) sent += await send(records);
        lastId = rows[rows.length - 1].id;
        log(`${dryRun ? '[dry run] ' : ''}page ${pages}: ${rows.length} rows (total ${read}), last id ${lastId}`);
        if (rows.length < page) break;
        if (pause) await new Promise((r) => setTimeout(r, pause));
    }
    return { read, sent, lastId, pages, sample };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const o = parseArgs(process.argv.slice(2));
    const need = ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'D1_DATABASE_ID', ...(o.send ? ['COVERAGE_STREAM_URL'] : [])].filter((k) => !process.env[k]);
    if (need.length) { console.error(`Set ${need.join(', ')} first.`); process.exit(1); }
    const env = { COVERAGE_STREAM_URL: process.env.COVERAGE_STREAM_URL, COVERAGE_STREAM_TOKEN: process.env.COVERAGE_STREAM_TOKEN };
    const readPage = d1Reader({ accountId: process.env.CLOUDFLARE_ACCOUNT_ID, databaseId: process.env.D1_DATABASE_ID, token: process.env.CLOUDFLARE_API_TOKEN });
    console.log(o.send ? 'Sending to the archive stream.' : 'DRY RUN: nothing will be sent. Add --send to send.');
    backfill({ readPage, send: (recs) => sendRecords(env, recs, { timeoutMs: 30000 }), dryRun: !o.send, after: o.after, page: o.page, limit: o.limit, pause: o.pause })
        .then((r) => { console.log(JSON.stringify({ read: r.read, sent: r.sent, pages: r.pages, lastId: r.lastId })); if (r.sample) console.log('sample record:', JSON.stringify(r.sample)); })
        .catch((e) => { console.error('backfill stopped:', e.message, '- resume with --after <the last id printed above>'); process.exit(1); });
}
