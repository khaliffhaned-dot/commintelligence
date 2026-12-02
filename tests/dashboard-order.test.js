import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const code = transformSync(fs.readFileSync(new URL('../dashboard-order.ts', import.meta.url), 'utf8'), { loader: 'ts', format: 'esm' }).code;
const { normaliseOrder, moveTo, loadLayout, saveLayout, sameOrder, LAYOUT_KEY } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const B = ['actions', 'kpis', 'map', 'social', 'charts', 'insights', 'headlines'];
const K = ['net', 'articles', 'negative', 'sector'];
const store = (initial) => { const m = new Map(initial ? [[LAYOUT_KEY, initial]] : []); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), m }; };

test('a stored order is made safe: unknown ids and repeats go, and a section added since is placed after the one before it by default', () => {
    const out = normaliseOrder(['map', 'gone', 'map', 'actions'], B);
    assert.equal(new Set(out).size, B.length, 'every section exactly once');
    assert.ok(out.indexOf('map') < out.indexOf('actions'), 'the order the person chose is kept');
    // "social" was added after this order was saved: it lands straight after the section before it, not at the very end
    const saved = ['headlines', 'actions', 'kpis', 'map', 'charts', 'insights'];
    const withNew = normaliseOrder(saved, B);
    assert.equal(withNew.indexOf('social'), withNew.indexOf('map') + 1);
    assert.deepEqual(normaliseOrder(undefined, B), B);
    assert.deepEqual(normaliseOrder('nonsense', B), B);
    assert.deepEqual(normaliseOrder([1, null, {}], B), B);
});

test('moving a section puts it where asked, and clamps at the ends', () => {
    assert.deepEqual(moveTo(B, B, 'map', 0).slice(0, 2), ['map', 'actions']);
    assert.deepEqual(moveTo(B, B, 'actions', 99).slice(-2), ['headlines', 'actions']);
    assert.deepEqual(moveTo(B, B, 'actions', -5)[0], 'actions');
    assert.deepEqual(moveTo(B, B, 'nope', 2), B, 'an unknown id changes nothing');
    assert.deepEqual(moveTo(B, B, 'kpis', 1), B, 'moving to where it already is changes nothing');
    assert.deepEqual(moveTo(K, K, 'sector', 0), ['sector', 'net', 'articles', 'negative']);
});

test('a section that is not showing keeps its own slot, so it returns where it was', () => {
    const order = ['a', 'b', 'hidden', 'c', 'd'];
    const out = moveTo(order, ['a', 'b', 'c', 'd'], 'd', 0);
    assert.deepEqual(out, ['d', 'a', 'hidden', 'b', 'c']);
    assert.equal(out.indexOf('hidden'), 2);
});

test('the layout is read back safely, whatever the storage holds', () => {
    assert.deepEqual(loadLayout(B, K, null), { blocks: B, kpis: K }, 'no storage at all');
    assert.deepEqual(loadLayout(B, K, store('{not json')), { blocks: B, kpis: K }, 'corrupt');
    assert.deepEqual(loadLayout(B, K, { getItem() { throw new Error('blocked'); } }), { blocks: B, kpis: K }, 'storage that throws');
    const l = loadLayout(B, K, store(JSON.stringify({ blocks: ['map', 'actions'], kpis: ['sector', 'net', 'articles', 'negative'] })));
    assert.equal(l.blocks[0], 'map');
    assert.equal(l.kpis[0], 'sector');
    assert.equal(l.blocks.length, B.length);
    assert.equal(l.kpis.length, K.length);
});

test('saving keeps the order, and the default order clears the entry instead of storing it', () => {
    const s = store();
    const moved = { blocks: moveTo(B, B, 'map', 0), kpis: K };
    assert.equal(saveLayout(moved, B, K, s), true);
    assert.ok(s.m.has(LAYOUT_KEY));
    assert.equal(saveLayout({ blocks: B, kpis: K }, B, K, s), true);
    assert.ok(!s.m.has(LAYOUT_KEY), 'reset leaves nothing behind');
});

test('storage that refuses is reported, not thrown', () => {
    assert.equal(saveLayout({ blocks: moveTo(B, B, 'map', 0), kpis: K }, B, K, { setItem() { throw new Error('full'); }, removeItem() {} }), false);
    assert.equal(saveLayout({ blocks: B, kpis: K }, B, K, null), false);
    assert.equal(sameOrder(B, [...B]), true);
});

test('the page offers the arrangement three ways, keeps handles out of the PDF, and says when the browser would not keep it', () => {
    const comp = fs.readFileSync(new URL('../src/dashboard/BriefingDashboard.tsx', import.meta.url), 'utf8');
    assert.ok(!/>{editing ? 'Done arranging' : 'Arrange'}</.test(comp), 'the Arrange button was removed from the header');
    assert.match(comp, /draggable aria-hidden="true"/, 'drag with a pointer');
    assert.match(comp, /aria-label=\{`Move \$\{label\} \$\{prev\}`\}/, 'arrow buttons for keyboard and touch');
    assert.ok(!/>Reset layout</.test(comp), 'and so was its Reset button');
    assert.match(comp, /'data-no-pdf': true/, 'handles never reach the PDF');
    assert.match(comp, /ONE structure in both modes/, 'toggling Arrange must not remount the charts');
    assert.match(comp, /aria-live="polite" data-no-pdf>\{said\}/, 'each move is announced');
    assert.match(comp, /This browser would not keep the order/, 'a refusal by storage is not silent');
    assert.match(comp, /m\.resize\(\)/, 'a moved map is told its box changed');
});
