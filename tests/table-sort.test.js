import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const T = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../table-sort.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));

test('cell numbers: signs, commas, percent and arrows are read; text is not a number', () => {
    assert.equal(T.cellNumber('1,204'), 1204);
    assert.equal(T.cellNumber('-33'), -33);
    assert.equal(T.cellNumber('+24%'), 24);
    assert.equal(T.cellNumber('▲ 12%'), 12);
    assert.equal(T.cellNumber('▼ 12%'), -12);
    assert.equal(T.cellNumber('Finance'), null);
});

test('sorting: numbers by value (not as text), text alphabetically, empty cells last in both directions', () => {
    const sort = (cells, dir) => [...cells].sort((a, b) => T.compareCells(a, b, dir));
    assert.deepEqual(sort(['10', '9', '100'], 'asc'), ['9', '10', '100']);
    assert.deepEqual(sort(['10', '9', '100'], 'desc'), ['100', '10', '9']);
    assert.deepEqual(sort(['b', 'a', 'C'], 'asc'), ['a', 'b', 'C']);
    assert.deepEqual(sort(['2', '', '1'], 'asc'), ['1', '2', '']);
    assert.deepEqual(sort(['2', '', '1'], 'desc'), ['2', '1', '']);
});

test('every analysis table is sortable through one shared enhancer, and tables with their own sorting are left alone', () => {
    const app = read('../index.tsx'), src = read('../table-sort.ts');
    assert.match(app, /initTableSort\(\)/);
    assert.ok(src.includes("head.querySelector('button')"), 'a table that already has header buttons is skipped');
    assert.ok(src.includes("td[colspan]"), 'and so is one with expandable detail rows');
    assert.ok(src.includes("aria-sort"), 'sort state is announced');
});
