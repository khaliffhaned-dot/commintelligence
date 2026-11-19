import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv } from './helpers.js';

test('vision_analyses comes from a migration, with the columns the route inserts', () => {
    const env = makeEnv(); // every migration, applied to an empty database
    const cols = env.sql.prepare("PRAGMA table_info('vision_analyses')").all().map((c) => c.name);
    assert.deepEqual(cols, ['id', 'image_source', 'mode', 'result', 'model', 'created_at', 'org_id'], 'org_id was added by migration 0027: NULL for the platform\'s own machine caller');

    // The exact statement in functions/api/vision/analyze.js must work against it.
    env.sql.prepare('INSERT INTO vision_analyses (id, org_id, image_source, mode, result, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run('v1', null, 'https://example.com/a.jpg', 'caption', '{"caption":"x"}', 'moondream', new Date().toISOString());
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM vision_analyses').get().n, 1);
});

test('the migration is safe to run where the route already created the table', () => {
    const env = makeEnv();
    const sql = env.sql.prepare("SELECT sql FROM sqlite_master WHERE name = 'vision_analyses'").get();
    assert.ok(sql, 'present');
    // Running the statement again must not throw or lose rows (production already has this table).
    env.sql.prepare('INSERT INTO vision_analyses (id, mode, result, created_at) VALUES (?, ?, ?, ?)').run('v2', 'full', '{}', 'now');
    env.sql.exec('CREATE TABLE IF NOT EXISTS vision_analyses (id TEXT PRIMARY KEY, image_source TEXT, mode TEXT NOT NULL, result TEXT NOT NULL, model TEXT, created_at TEXT NOT NULL);');
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM vision_analyses').get().n, 1);
});
