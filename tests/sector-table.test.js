import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
const code = transformSync(fs.readFileSync(new URL('../sector-table.ts', import.meta.url), 'utf8'), { loader: 'ts', format: 'esm' }).code;
const { sortSectors, sectorTotal, netPct, changePct } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const rows = [
    { sector: 'Finance', n: 10, pos: 6, neu: 2, neg: 2, prevN: 5 },
    { sector: 'Energy', n: 20, pos: 4, neu: 6, neg: 10, prevN: null },
    { sector: 'Property', n: 5, pos: 5, neu: 0, neg: 0, prevN: 10 },
];
test('net and change', () => { assert.equal(netPct(6, 2, 10), 40); assert.equal(netPct(0, 0, 0), 0); assert.equal(changePct(10, 5), 100); assert.equal(changePct(5, null), null); assert.equal(changePct(5, 0), null); });
test('sorts by name, articles, net and change; rows with no change history are always last', () => {
    const names = (s) => sortSectors(rows, s).map((r) => r.sector);
    assert.deepEqual(names({ key: 'sector', dir: 'asc' }), ['Energy', 'Finance', 'Property']);
    assert.deepEqual(names({ key: 'n', dir: 'desc' }), ['Energy', 'Finance', 'Property']);
    assert.deepEqual(names({ key: 'net', dir: 'desc' }), ['Property', 'Finance', 'Energy']);
    assert.deepEqual(names({ key: 'change', dir: 'desc' }), ['Finance', 'Property', 'Energy']);
    assert.deepEqual(names({ key: 'change', dir: 'asc' }), ['Property', 'Finance', 'Energy']);
    assert.equal(rows[0].sector, 'Finance', 'the input is not changed');
});
test('the total adds every sector and only gives a change when all have history', () => {
    const t = sectorTotal(rows);
    assert.deepEqual([t.n, t.pos, t.neu, t.neg, t.net, t.change], [35, 15, 8, 12, 9, null]);
    assert.equal(sectorTotal([rows[0], rows[2]]).change, 0);
    assert.deepEqual(sectorTotal([]), { n: 0, pos: 0, neu: 0, neg: 0, net: 0, change: null });
});
