import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

// The helpers live in index.tsx, so this test cuts them out of the real file and runs them as written.
const src = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const a = src.indexOf('const DASH_NS = ');
const b = src.indexOf('/** Blocks shaped like the dashboard');
assert.ok(a > 0 && b > a, 'the helpers are in index.tsx');
const code = transformSync(
    `const escapeHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');\n${src.slice(a, b)}\nexport { sparkline, glanceLines, DASH_NS };`,
    { loader: 'ts', format: 'esm' },
).code;
const { sparkline, glanceLines, DASH_NS } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const ago = (ts) => `${Math.round((1_800_000_000 - ts) / 60)} min ago`;

const base = (x = {}) => ({
    generatedAt: 1_800_000_000, collectingSince: 1_800_000_000 - 10 * 86400, articles24h: 148, articlesPrev24h: 132,
    sentimentMix: { Positive: 190, Neutral: 132, Negative: 90 },
    trend: [
        { day: '2026-11-13', n: 60, pos: 30, neg: 10 }, { day: '2026-11-14', n: 70, pos: 35, neg: 14 }, { day: '2026-11-15', n: 80, pos: 20, neg: 40 },
        { day: '2026-11-16', n: 90, pos: 45, neg: 15 }, { day: '2026-11-17', n: 2, pos: 0, neg: 1 },
    ],
    sectors: [
        { sector: 'Finance', sentiment: 'Positive', n: 50 }, { sector: 'Finance', sentiment: 'Negative', n: 10 }, { sector: 'Finance', sentiment: 'Neutral', n: 24 },
        { sector: 'Politics', sentiment: 'Negative', n: 30 }, { sector: 'Politics', sentiment: 'Neutral', n: 10 },
        { sector: 'Other', sentiment: 'Negative', n: 200 }, { sector: 'Health', sentiment: 'Negative', n: 4 },
    ],
    quality: { total: 400, tagged: 364 }, lastPull: 1_800_000_000 - 14 * 60, ...x,
});

test('sparkline: a path through the points with the values in its label; gaps stay gaps; nothing is drawn from fewer than two points', () => {
    const svg = sparkline([1, 3, 2, 5], 'Articles per day: 1, 3, 2, 5');
    assert.match(svg, /^<svg class="spark" viewBox="0 0 84 28" role="img" aria-label="Articles per day: 1, 3, 2, 5">/);
    assert.equal((svg.match(/M/g) || []).length, 1, 'one unbroken line');
    const gap = sparkline([1, null, 2, 3], 'x');
    assert.equal((gap.match(/M/g) || []).length, 2, 'a missing day breaks the line');
    assert.equal(sparkline([5], 'x'), '');
    assert.equal(sparkline([null, null, 4], 'x'), '');
    assert.match(sparkline([2, 2, 2], 'flat'), /M3\.0 14\.0 L/, 'a flat series is drawn level, in the middle');
    assert.match(sparkline([1, 2], 'x', 'good'), /class="spark spark--good"/);
    assert.doesNotMatch(sparkline([1, 2], '<script>x</script>'), /<script>/, 'the label is escaped');
});

test('glanceLines: sentences built from the numbers given, each with its evidence', () => {
    const lines = glanceLines(base(), 1_800_000_000, ago);
    assert.equal(lines[0], '148 articles in the last 24 hours, 12% more than the 24 hours before.');
    assert.match(lines[1], /^Coverage leans positive over the last 7 days \(net sentiment \+24 across 412 tagged articles\)/);
    assert.match(lines[1], /the weakest day was 15 Nov \(-25\)\.$/, 'the weak day has at least 5 articles; the 2-article day is ignored');
    assert.equal(lines[2], 'Most covered sector: Finance (84 tagged articles).');
    assert.equal(lines[3], 'Most negative sector: Politics (net -75 across 40 tagged articles).');
    assert.equal(lines[4], '91% of the last 7 days’ articles are AI-tagged, and the newest collection run was 14 min ago.');
    assert.equal(lines.length, 5);
});

test('glanceLines: a line appears only when there is enough data behind it', () => {
    const none = glanceLines(base({ sentimentMix: { Positive: 0, Neutral: 0, Negative: 0 }, trend: [], sectors: [], quality: { total: 0, tagged: 0 }, lastPull: null, collectingSince: null, articles24h: 1 }), 1_800_000_000, ago);
    assert.deepEqual(none, ['1 article in the last 24 hours.']);
    assert.ok(!glanceLines(base({ collectingSince: 1_800_000_000 - 86400 }), 1_800_000_000, ago)[0].includes('more than'), 'no comparison before two days of data');
    const small = glanceLines(base({ sectors: [{ sector: 'Finance', sentiment: 'Positive', n: 30 }, { sector: 'Health', sentiment: 'Negative', n: 6 }] }), 1_800_000_000, ago);
    assert.ok(!small.some((l) => l.startsWith('Most negative')), 'a sector with fewer than 10 tagged articles is not called out for its tone');
    const flat = glanceLines(base({ trend: base().trend.slice(0, 2) }), 1_800_000_000, ago);
    assert.ok(!flat[1].includes('weakest day'), 'fewer than three usable days: no "weakest day"');
    assert.ok(!glanceLines(base(), 1_800_000_000, ago).some((l) => /Other/.test(l)), '"Other" is never named as a sector');
    assert.match(glanceLines(base({ articles24h: 90, articlesPrev24h: 100 }), 1_800_000_000, ago)[0], /10% fewer/);
    assert.equal(glanceLines(base({ articles24h: 100, articlesPrev24h: 100 }), 1_800_000_000, ago)[0], '100 articles in the last 24 hours.', 'no change, no comparison phrase');
});

test('glanceLines: every number in the text comes from the data (nothing invented)', () => {
    const d = base();
    const allowed = new Set(['148', '12', '7', '24', '412', '15', '25', '84', '40', '75', '91', '14', '24', '2026']);
    for (const line of glanceLines(d, 1_800_000_000, ago)) for (const n of line.match(/\d+/g) || []) assert.ok(allowed.has(n), `unexpected number ${n} in: ${line}`);
    assert.equal(DASH_NS(190, 90, 412), 24);
});

test('the Overview uses the helpers: sparklines in the figures, and the rule-based lines open the PDF report', () => {
    // the figures are props of the React component (src/dashboard/BriefingDashboard.tsx)
    const comp = fs.readFileSync(new URL('../src/dashboard/BriefingDashboard.tsx', import.meta.url), 'utf8');
    assert.match(src, /label: 'Articles in the last 24 hours', value: String\(d\.articles24h\), icon: 'stack', sparkHtml: sparkArticles/);
    assert.match(src, /sparkHtml: sparkNet, tagged/);
    // The card gave its place to share of voice; the same lines still lead the exported briefing, where they are labelled as rule-based.
    assert.match(src, /glance: glanceLines\(d, nowTs, timeAgo\)/, 'the PDF carries them');
    assert.ok(!comp.includes('p.glance'), 'and the page no longer repeats them beside the AI summary');
    assert.match(fs.readFileSync(new URL('../report-briefing.ts', import.meta.url), 'utf8'), /No AI model is involved/, 'the report says the lines are rule-based');
});
