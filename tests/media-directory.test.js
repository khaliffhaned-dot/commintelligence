import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
import { parseCsv, rowsToContacts } from '../functions/_lib/csv.js';

const src = fs.readFileSync(new URL('../media-directory.ts', import.meta.url), 'utf8');
const M = await import('data:text/javascript;base64,' + Buffer.from(transformSync(src, { loader: 'ts', format: 'esm' }).code).toString('base64'));

test('the directory lists outlets only: unique names, valid types and languages, no people and no email addresses', () => {
    const names = M.MEDIA_DIRECTORY.map((x) => x.name.toLowerCase());
    assert.equal(new Set(names).size, names.length, 'no outlet twice');
    assert.ok(M.MEDIA_DIRECTORY.length >= 65, 'a full list, not a sample');
    for (const x of M.MEDIA_DIRECTORY) {
        assert.ok(M.OUTLET_TYPES.includes(x.type), x.name + ' has a known type');
        assert.ok(M.OUTLET_LANGUAGES.includes(x.language), x.name + ' has a known language');
        assert.doesNotMatch(JSON.stringify(x), /@|https?:/, x.name + ' has no email or scheme in it');
    }
    for (const lang of M.OUTLET_LANGUAGES) assert.ok(M.MEDIA_DIRECTORY.some((x) => x.language === lang), 'covers ' + lang);
});

test('filters by text, type and language', () => {
    const star = M.filterDirectory(M.MEDIA_DIRECTORY, 'the star', '', '');
    assert.ok(star.some((x) => x.name === 'The Star'));
    assert.ok(M.filterDirectory(M.MEDIA_DIRECTORY, '', 'Radio', 'Tamil').every((x) => x.type === 'Radio' && x.language === 'Tamil'));
    assert.equal(M.filterDirectory(M.MEDIA_DIRECTORY, 'zzzz-not-an-outlet', '', '').length, 0);
});

test('the CSV it writes is read back by the Media List import with nothing lost', () => {
    const csv = M.directoryCsv(M.MEDIA_DIRECTORY);
    const parsed = parseCsv(csv);
    assert.ok(!parsed.error);
    const mapped = rowsToContacts(parsed.rows);
    assert.ok(!mapped.error);
    const desks = M.MEDIA_DIRECTORY.reduce((n, x) => n + (x.desks || []).length, 0);
    assert.ok(desks >= 20, 'the big newsrooms are split into desks');
    assert.equal(mapped.records.length, M.MEDIA_DIRECTORY.length + desks, 'one newsroom contact per outlet plus one per desk');
    assert.ok(mapped.records.some((r) => r.name === 'The Edge Malaysia Property desk'));
    assert.ok(M.MEDIA_DIRECTORY.some((x) => x.type === 'International' && x.name === 'Reuters'));
    const first = mapped.records[0];
    assert.match(first.name, /newsroom$/);
    assert.ok(first.name.length <= 120 && first.outlet);
    assert.ok(mapped.records.every((r) => !r.email), 'no email addresses are invented');
});
