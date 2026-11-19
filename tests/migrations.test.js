import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkMigrations } from '../scripts/check-migrations.mjs';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const f = (name, sql) => ({ name, sql });

test('migrations: the real migrations pass every safety rule', () => {
    const files = fs.readdirSync(dir).filter((n) => n.endsWith('.sql')).map((name) => f(name, fs.readFileSync(path.join(dir, name), 'utf8')));
    assert.deepEqual(checkMigrations(files), []);
});

test('migrations: gaps, duplicates and bad names are caught', () => {
    const ok = 'CREATE TABLE t (id INTEGER);';
    assert.ok(checkMigrations([f('0001_a.sql', ok), f('0003_b.sql', 'CREATE TABLE u (id INTEGER);')]).some((p) => /expected number 0002/.test(p)));
    assert.ok(checkMigrations([f('0001_a.sql', ok), f('0001_b.sql', 'CREATE TABLE u (id INTEGER);')]).some((p) => /gap or duplicate/.test(p)));
    assert.ok(checkMigrations([f('first.sql', ok)]).some((p) => /must look like/.test(p)));
});

test('migrations: destructive statements need an explicit, reasoned annotation', () => {
    const base = f('0001_a.sql', 'CREATE TABLE t (id INTEGER, n TEXT);');
    for (const bad of ['DROP TABLE t;', 'DELETE FROM t;', 'UPDATE t SET n = 1;', 'ALTER TABLE t DROP COLUMN n;']) {
        assert.ok(checkMigrations([base, f('0002_b.sql', bad)]).some((p) => /destructive|every row/.test(p)), bad);
    }
    assert.deepEqual(checkMigrations([base, f('0002_b.sql', 'UPDATE t SET n = 1 WHERE id = 2;')]), [], 'a targeted update is fine');
    assert.deepEqual(checkMigrations([base, f('0002_b.sql', '-- allow-destructive: removing the unused table\nDROP TABLE t;')]), [], 'annotated with a reason');
    assert.ok(checkMigrations([base, f('0002_b.sql', '-- allow-destructive:\nDROP TABLE t;')]).length > 0, 'an annotation without a reason does not count');
});

test('migrations: NOT NULL columns need a default, and broken SQL is reported', () => {
    const base = f('0001_a.sql', 'CREATE TABLE t (id INTEGER);');
    assert.ok(checkMigrations([base, f('0002_b.sql', 'ALTER TABLE t ADD COLUMN n TEXT NOT NULL;')]).some((p) => /needs a DEFAULT/.test(p)));
    assert.deepEqual(checkMigrations([base, f('0002_b.sql', "ALTER TABLE t ADD COLUMN n TEXT NOT NULL DEFAULT 'x';")]), []);
    assert.ok(checkMigrations([base, f('0002_b.sql', 'CREATE TABEL oops;')]).some((p) => /does not apply cleanly/.test(p)));
});
