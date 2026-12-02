import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const code = transformSync(fs.readFileSync(new URL('../dashboard-actions.ts', import.meta.url), 'utf8'), { loader: 'ts', format: 'esm' }).code;
const { actionsFor, MAX_ACTIONS, MIN_SECTOR_SAMPLE } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const calm = { tagged: 120, net: 8, negShare: 0.15, todayAlert: '', negativeLatest: 0, sectors: [], spike: null, objectives: { total: 0, met: 0, behind: 0 }, stale: false, canPull: true };
const run = (o = {}) => actionsFor({ ...calm, ...o });
const levels = (a) => a.map((x) => x.level);

test('a calm week says so once, with what it rests on, instead of leaving the panel empty', () => {
    const a = run();
    assert.equal(a.length, 1);
    assert.equal(a[0].level, 'clear');
    assert.match(a[0].why, /120 tagged articles/);
});

test('too few tagged articles is not "all clear": it says the numbers are thin, and does not contradict itself with a clear line', () => {
    const a = run({ tagged: 10, net: 0, negShare: 0.2 });
    assert.deepEqual(levels(a), ['note']);
    assert.match(a[0].title, /very few articles/);
    assert.equal(run({ tagged: 0, net: null, negShare: 0 })[0].level, 'clear');
    assert.match(run({ tagged: 0, net: null, negShare: 0 })[0].title, /yet/);
});

test('negative today is the first line and opens the negative coverage; the weekly lean is not shown twice beside it', () => {
    const a = run({ todayAlert: 'Negative coverage is high today: 12 of 20 tagged articles are negative.', net: -30, negShare: 0.5 });
    assert.equal(a[0].level, 'act');
    assert.deepEqual(a[0].target, { kind: 'coverage', sentiment: 'Negative' });
    assert.equal(a.filter((x) => x.level === 'act').length, 1);
});

test('a negative week needs a sample of 20: three articles do not make it "the week leans negative"', () => {
    assert.equal(run({ tagged: 12, net: -40, negShare: 0.6 }).some((x) => x.level === 'act'), false);
    assert.equal(run({ tagged: 30, net: -40, negShare: 0.6 })[0].level, 'act');
});

test('the worst sector is named only with 5 or more tagged articles, and opens that sector', () => {
    const sectors = [{ name: 'Banking & Finance', pos: 0, neg: 4, total: 4 }, { name: 'Energy', pos: 1, neg: 6, total: 8 }, { name: 'Telecom', pos: 5, neg: 0, total: 6 }];
    const a = run({ sectors });
    const line = a.find((x) => /leans negative/.test(x.title));
    assert.ok(line, 'Energy qualifies');
    assert.equal(line.title, 'Energy leans negative');
    assert.match(line.why, /-62/);
    assert.deepEqual(line.target, { kind: 'coverage', sector: 'Energy' });
    assert.ok(!a.some((x) => /Banking/.test(x.title)), 'four articles is too few');
    assert.equal(MIN_SECTOR_SAMPLE, 5);
});

test('lines are ranked act, watch, note, and cut to four', () => {
    const a = run({
        todayAlert: 'x', negativeLatest: 3, stale: true, tagged: 15,
        sectors: [{ name: 'Energy', pos: 0, neg: 7, total: 8 }],
        spike: { label: '28 Nov', n: 80, ratio: 3 }, objectives: { total: 4, met: 1, behind: 2 },
    });
    assert.equal(a.length, MAX_ACTIONS);
    assert.deepEqual(levels(a), [...levels(a)].sort((x, y) => ['act', 'watch', 'note', 'clear'].indexOf(x) - ['act', 'watch', 'note', 'clear'].indexOf(y)));
    assert.equal(a[0].level, 'act');
    assert.ok(!levels(a).includes('note'), 'notes are the first to be cut');
});

test('negative stories are counted with the right plural, and a spike and a behind objective go where they should', () => {
    assert.equal(run({ negativeLatest: 1 }).find((x) => /negative stor/.test(x.title)).title, 'Review 1 negative story');
    assert.equal(run({ negativeLatest: 3 }).find((x) => /negative stor/.test(x.title)).title, 'Review 3 negative stories');
    const spike = run({ spike: { label: '28 Nov', n: 80, ratio: 3.2 } }).find((x) => /spiked/.test(x.title));
    assert.match(spike.why, /80 articles, 3\.2× the usual day/);
    const obj = run({ objectives: { total: 5, met: 2, behind: 1 } }).find((x) => /objective/.test(x.title));
    assert.equal(obj.title, '1 objective behind');
    assert.deepEqual(obj.target, { kind: 'view', view: 'measure-objectives-view' });
});

test('stale data offers a pull, or a refresh when the person cannot pull', () => {
    assert.equal(run({ stale: true }).find((x) => x.target.kind === 'pull').cta, 'Pull latest');
    assert.equal(run({ stale: true, canPull: false }).find((x) => x.target.kind === 'pull').cta, 'Refresh');
});

test('every line stands on a count: nothing is claimed without its denominator', () => {
    const a = run({ todayAlert: 'Negative coverage is high today: 12 of 20 tagged articles are negative.', negativeLatest: 2, sectors: [{ name: 'Energy', pos: 0, neg: 7, total: 8 }], spike: { label: '28 Nov', n: 80, ratio: 3 } });
    for (const x of a) assert.match(`${x.title} ${x.why}`, /\d/, x.title);
});

test('every line belongs under one of the four key numbers, and the right one', () => {
    const tile = (a, re) => a.find((x) => re.test(x.title)).tile;
    assert.equal(tile(run({ todayAlert: 'x' }), /rising today/), 'negative');
    assert.equal(tile(run({ negativeLatest: 2 }), /negative stor/), 'negative');
    assert.equal(tile(run({ sectors: [{ name: 'Energy', pos: 0, neg: 7, total: 8 }] }), /leans negative/), 'sector');
    assert.equal(tile(run({ spike: { label: '28 Nov', n: 80, ratio: 3 } }), /spiked/), 'articles');
    assert.equal(tile(run({ stale: true }), /out of date/), 'articles');
    assert.equal(tile(run({ objectives: { total: 3, met: 1, behind: 1 } }), /objective/), 'net');
    assert.equal(tile(run({ tagged: 10, net: 0, negShare: 0.2 }), /very few/), 'net');
    assert.equal(run()[0].tile, 'net', 'and the all-clear line sits under the headline number');
    const all = actionsFor({ ...calm, todayAlert: 'x', negativeLatest: 3, stale: true, tagged: 15, sectors: [{ name: 'Energy', pos: 0, neg: 7, total: 8 }], spike: { label: '28 Nov', n: 80, ratio: 3 }, objectives: { total: 4, met: 1, behind: 2 } });
    for (const a of all) assert.ok(['net', 'articles', 'negative', 'sector'].includes(a.tile), a.title);
});
