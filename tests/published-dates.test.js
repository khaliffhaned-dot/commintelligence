import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDb } from './helpers.js';
import { correctPublished, parseRss } from '../functions/_lib/intel.js';

const NOW = 1_800_000_000;

test('correctPublished: sensible times are untouched; local time mislabelled as UTC loses its 8 hours; a wrong clock becomes now', () => {
    assert.equal(correctPublished(NOW - 3600, NOW), NOW - 3600);
    assert.equal(correctPublished(NOW, NOW), NOW);
    assert.equal(correctPublished(NOW + 299, NOW), NOW + 299, 'five minutes of clock difference is tolerated');
    assert.equal(correctPublished(NOW + 8 * 3600 - 600, NOW), NOW - 600, 'written as +0000 but really UTC+8: ten minutes old');
    assert.equal(correctPublished(NOW + 7 * 3600, NOW), NOW - 3600);
    assert.equal(correctPublished(NOW + 8 * 3600 + 301, NOW), NOW, 'still ahead after correction (more than 8 hours): not trusted');
    assert.equal(correctPublished(NOW + 30 * 86400, NOW), NOW);
    assert.equal(correctPublished(NOW - 40 * 86400, NOW), NOW - 40 * 86400, 'old articles are never touched');
});

test('parseRss applies the correction, so a feed that writes UTC+8 as UTC no longer lands in the future', () => {
    const real = Math.floor(Date.now() / 1000);
    const asLocal = new Date((real - 600 + 8 * 3600) * 1000).toUTCString().replace('GMT', '+0000'); // ten minutes ago in Malaysia, labelled UTC
    const xml = `<rss><channel><item><title>Berita</title><link>https://bh.example.com/a</link><pubDate>${asLocal}</pubDate></item></channel></rss>`;
    const [item] = parseRss(xml, 10, 'Berita Harian');
    assert.ok(item.publishedAt <= real + 5 && item.publishedAt >= real - 700, `corrected to about ten minutes ago, got ${real - item.publishedAt}s ago`);
});

test('migration 0029 repairs stored rows and can be run again without changing anything', async () => {
    const { sql } = makeDb(); // every migration applied, including this one, to an empty database
    const fs = await import('node:fs');
    const text = fs.readFileSync(new URL('../migrations/0029_fix_future_published_dates.sql', import.meta.url), 'utf8');
    const ins = sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, classified) VALUES (?,?,?,?,?,?,0)');
    ins.run('ok', 't', 'u1', 's', NOW - 100, NOW);                // fine
    ins.run('local', 't', 'u2', 's', NOW + 8 * 3600 - 900, NOW);  // UTC+8 written as UTC
    ins.run('wild', 't', 'u3', 's', NOW + 20 * 3600, NOW);        // wrong clock
    sql.exec(text);
    const rows = Object.fromEntries(sql.prepare('SELECT id, published_at FROM items').all().map((r) => [r.id, r.published_at]));
    assert.deepEqual(rows, { ok: NOW - 100, local: NOW - 900, wild: NOW });
    sql.exec(text);
    assert.deepEqual(Object.fromEntries(sql.prepare('SELECT id, published_at FROM items').all().map((r) => [r.id, r.published_at])), rows, 'second run changes nothing');
});
