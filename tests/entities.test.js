import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './helpers.js';

const { findEntities, ENTITIES } = await load('functions/_lib/entities.js');
const { extractTopics } = await load('functions/_lib/topics.js');
const names = (t) => findEntities(t).found.map((x) => x.name);

test('different spellings of one body are found as one entity', () => {
    for (const t of ['KWSP raises dividend', 'EPF raises dividend', 'Kumpulan Wang Simpanan Pekerja raises dividend']) assert.deepEqual(names(t), ['KWSP (EPF)'], t);
    assert.deepEqual(names('SPRM probe widens').concat(names('MACC probe widens')), ['SPRM (MACC)', 'SPRM (MACC)']);
});

test('short acronyms that are also words only count when written as acronyms', () => {
    assert.deepEqual(names('PAS slams the plan'), ['PAS']);
    assert.deepEqual(names('pas tiga bola'), []);
    assert.deepEqual(names('Grab raises fares'), ['Grab']);
    assert.deepEqual(names('grab the chance'), []);
    assert.deepEqual(names('Digital growth'), [], 'a name inside a longer word is not a match');
});

test('the directory is well formed: unique names, known types, no empty aliases', () => {
    const seen = new Set();
    for (const e of ENTITIES) {
        assert.ok(!seen.has(e.name), e.name + ' twice'); seen.add(e.name);
        assert.ok(['party', 'government', 'company', 'place', 'issue'].includes(e.type), e.name);
        assert.ok(e.aliases.length && e.aliases.every((a) => a.trim() === a && a.length >= 2), e.name + ' aliases');
    }
    assert.ok(ENTITIES.length >= 80);
});

test('topics merge aliases into one counted name, and the words inside a name are not also counted', () => {
    const rows = ['KWSP dividend rises', 'EPF members get more', 'Kumpulan Wang Simpanan Pekerja reports record'].map((title) => ({ title, sentiment: 'Positive', classified: 1 }));
    const t = extractTopics(rows);
    const k = t.find((x) => x.term === 'KWSP (EPF)');
    assert.equal(k.n, 3);
    assert.equal(k.type, 'government');
    assert.equal(k.net, 1);
    assert.ok(!t.some((x) => /^(Kumpulan|Simpanan|Wang|Pekerja)$/i.test(x.term)), 'words inside the name are not counted again');
});
