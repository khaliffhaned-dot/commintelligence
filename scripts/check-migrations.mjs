// Migration safety check. Run by `npm run verify` (and the pre-push hook) and by `npm run check:migrations`.
// Rules:
//   1. Files are named NNNN_name.sql, numbered 0001.. with no gaps or duplicates.
//   2. Each migration must apply cleanly, in order, to an empty database.
//   3. No destructive statements (DROP TABLE, DROP COLUMN, DELETE/UPDATE without WHERE, TRUNCATE) unless the file contains the line
//      `-- allow-destructive: <reason>`. A reviewer must then read it.
//   4. ALTER TABLE ... ADD COLUMN ... NOT NULL needs a DEFAULT (SQLite and D1 refuse it otherwise).
// Deploy order (see docs/DEPLOYING.md): migrations are applied BEFORE the code that needs them. Migrations must therefore be backward
// compatible with the code that is still running ("expand, then contract"): add columns and tables first, remove them in a later release.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

export function checkMigrations(files) {
    const problems = [];
    const names = files.map((f) => f.name).sort();
    names.forEach((n, i) => {
        const m = /^(\d{4})_[a-z0-9_]+\.sql$/.exec(n);
        if (!m) problems.push(`${n}: name must look like 0001_description.sql`);
        else if (Number(m[1]) !== i + 1) problems.push(`${n}: expected number ${String(i + 1).padStart(4, '0')} (gap or duplicate)`);
    });

    const db = new DatabaseSync(':memory:');
    for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
        const sql = f.sql;
        const stripped = sql.replace(/--.*$/gm, '');
        const allowed = /^--[ \t]*allow-destructive:[ \t]*\S+/m.test(sql);
        if (!allowed) {
            if (/\bDROP\s+(TABLE|COLUMN|INDEX)\b/i.test(stripped)) problems.push(`${f.name}: DROP is destructive (add "-- allow-destructive: reason" if intended)`);
            if (/\bTRUNCATE\b/i.test(stripped)) problems.push(`${f.name}: TRUNCATE is destructive`);
            for (const stmt of stripped.split(';')) {
                if (/^\s*(DELETE\s+FROM|UPDATE)\b/i.test(stmt) && !/\bWHERE\b/i.test(stmt) && !/^\s*UPDATE\b[\s\S]*\bSET\b[\s\S]*\bWHERE\b/i.test(stmt)) {
                    // A blanket UPDATE/DELETE is only acceptable as an explicit backfill, so it must be called out.
                    problems.push(`${f.name}: "${stmt.trim().slice(0, 60)}" changes every row (add "-- allow-destructive: reason" if intended)`);
                }
            }
        }
        for (const stmt of stripped.split(';')) {
            if (/\bADD\s+COLUMN\b/i.test(stmt) && /\bNOT\s+NULL\b/i.test(stmt) && !/\bDEFAULT\b/i.test(stmt)) problems.push(`${f.name}: ADD COLUMN ... NOT NULL needs a DEFAULT`);
        }
        try { db.exec(sql); } catch (e) { problems.push(`${f.name}: does not apply cleanly: ${e.message}`); break; }
    }
    return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const files = fs.readdirSync(dir).filter((n) => n.endsWith('.sql')).map((name) => ({ name, sql: fs.readFileSync(path.join(dir, name), 'utf8') }));
    const problems = checkMigrations(files);
    if (problems.length) { console.error('Migration check failed:\n - ' + problems.join('\n - ')); process.exit(1); }
    console.log(`Migration check passed (${files.length} migrations).`);
}
