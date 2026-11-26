import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const code = transformSync(fs.readFileSync(new URL('../report-briefing.ts', import.meta.url), 'utf8'), { loader: 'ts', format: 'esm' }).code;
const { niceMax, percentParts, latinOnly, buildBriefingPdf } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

/** A stand-in for jsPDF that records the text drawn on each page. */
function FakePdf() {
    let page = 1; const pages = [[]];
    const doc = {
        internal: { getNumberOfPages: () => pages.length },
        addPage() { pages.push([]); page = pages.length; },
        setPage(p) { page = p; },
        text(s, x, y) { pages[page - 1].push({ s: String(s), x, y }); },
        splitTextToSize: (s, w) => { const out = []; let line = ''; for (const word of String(s).split(' ')) { const t = line ? line + ' ' + word : word; if (t.length * 5 > w && line) { out.push(line); line = word; } else line = t; } if (line) out.push(line); return out; },
        getTextWidth: (s) => String(s).length * 5,
        pages,
    };
    return new Proxy(doc, { get: (t, k) => (k in t ? t[k] : () => {}) });
}

const model = (over = {}) => ({
    org: 'Acme Comms', client: 'Example Bank', reference: 'PRV-20261126-ABCDE', generated: '26 Nov 2026, 20:25 MYT', periodLabel: '20 Nov to 26 Nov 2026',
    status: { k: 'stable', label: 'Stable' }, heroLine: 'Coverage is balanced.', glance: ['10 articles in the last 24 hours.'],
    kpis: [{ label: 'Net sentiment', value: '0', sub: 'Positive minus negative', tone: 'neutral' }],
    mix: { Positive: 2, Neutral: 6, Negative: 2 },
    days: [{ label: '25 Nov', n: 0, net: null }, { label: '26 Nov', n: 10, net: 0 }],
    sectors: [{ name: 'Banking & Finance', pos: 1, neu: 2, neg: 0, total: 3 }],
    outlets: [{ name: 'The Star', n: 4 }],
    watch: [{ title: 'Flood relief questioned', url: 'https://example.com/a', source: 'Malaysiakini', publishedAt: Math.floor(Date.now() / 1000) - 3600, sector: 'Public Services', sentiment: 'Negative' }],
    latest: [], aiSummary: '', notes: [], taggedShare: 100, ...over,
});
const allText = (doc) => doc.pages.flat().map((t) => t.s).join('\n');

test('niceMax: rounds the axis top up to a readable step and never returns zero', () => {
    assert.deepEqual(niceMax(0), niceMax(0)); assert.ok(niceMax(0).max > 0);
    for (const v of [1, 7, 10, 23, 99, 140, 1234]) { const { max, step } = niceMax(v); assert.ok(max >= v, `${max} >= ${v}`); assert.ok(step > 0 && Number.isInteger(Math.round(max / step))); }
});

test('percentParts: whole-number parts that add up to 100, and zeros stay zero', () => {
    for (const vals of [[1, 1, 1], [2, 6, 2], [7, 0, 3], [1, 2, 997]]) { const p = percentParts(vals); assert.equal(p.reduce((a, b) => a + b, 0), 100); p.forEach((x) => assert.ok(Number.isInteger(x))); }
    assert.equal(percentParts([0, 5, 0])[0], 0);
    assert.deepEqual(percentParts([0, 0, 0]), [0, 0, 0]);
});

test('latinOnly: plain text and common punctuation pass; Chinese and Tamil do not', () => {
    assert.ok(latinOnly('Banking & Finance — “quoted” • €5…'));
    assert.ok(!latinOnly('马来西亚'));
    assert.ok(!latinOnly('மலேசியா'));
});

test('buildBriefingPdf: a real report of its own, with charts, the lists, method notes and numbered pages', () => {
    const doc = buildBriefingPdf(function () { return FakePdf(); }, model());
    const text = allText(doc);
    for (const s of ['Executive Briefing', 'In brief', 'Coverage and sentiment', 'Articles and net sentiment by day', 'Sentiment mix', 'Most covered sectors', 'Who is covering it', 'Needs attention', 'Latest headlines', 'About this report', 'PRV-20261126-ABCDE', 'Flood relief questioned'])
        assert.ok(text.includes(s), `has "${s}"`);
    const n = doc.pages.length;
    assert.ok(n >= 4, 'at least four pages');
    doc.pages.forEach((p, i) => assert.ok(p.some((t) => t.s === `Page ${i + 1} of ${n}`), `page ${i + 1} is numbered`));
    assert.ok(text.includes('Positive 20%') && text.includes('Neutral 60%') && text.includes('Negative 20%'));
});

test('buildBriefingPdf: the AI summary sits on the first page, labelled as an AI estimate; without one there is no AI section', () => {
    const withAi = buildBriefingPdf(function () { return FakePdf(); }, model({ aiSummary: 'Banks drew most coverage this week.' }));
    const p1 = withAi.pages[0].map((t) => t.s).join('\n');
    assert.ok(p1.includes('This week at a glance (AI estimate)') && p1.includes('Banks drew most coverage this week.'));
    const without = buildBriefingPdf(function () { return FakePdf(); }, model());
    assert.ok(!allText(without).includes('AI estimate)'));
});

test('buildBriefingPdf: empty data gives plain messages, not broken charts', () => {
    const doc = buildBriefingPdf(function () { return FakePdf(); }, model({ mix: { Positive: 0, Neutral: 0, Negative: 0 }, days: [], sectors: [], outlets: [], watch: [] }));
    const text = allText(doc);
    for (const s of ['No tagged articles in this period yet.', 'No sector data in this period yet.', 'No outlet data in this period yet.', 'No recent headline is tagged Negative.', 'No headlines stored yet.']) assert.ok(text.includes(s), s);
});

test('the dashboard Export PDF button builds the data report, not a screenshot of the app', () => {
    const src = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    const i = src.indexOf("'dash-export-pdf'"); assert.ok(i > 0);
    const handler = src.slice(i, i + 6000);
    assert.ok(handler.includes('buildBriefingPdf('), 'uses buildBriefingPdf');
    assert.ok(!handler.slice(0, handler.indexOf('buildBriefingPdf(')).includes('handleGenericPdfExport'), 'does not capture the screen');
});
