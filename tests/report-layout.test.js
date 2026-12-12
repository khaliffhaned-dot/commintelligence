import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const code = transformSync(fs.readFileSync(new URL('../report-layout.ts', import.meta.url), 'utf8'), { loader: 'ts', format: 'esm' }).code;
const { paginate, contents, reportReference, formatStamp, reportFileName, blockNodes, myDate, packPages } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const rules = { pageHeight: 800, top: 60, bottom: 50, gap: 10 }; // 690 usable
const blk = (height, title = '') => ({ height, title });

test('paginate: blocks stay whole, a block that does not fit starts the next page, and nothing overlaps or leaves the margins', () => {
    const { placements, pages } = paginate([blk(300, 'A'), blk(300, 'B'), blk(300, 'C'), blk(100, 'D')], rules);
    assert.deepEqual(placements.map((p) => [p.block, p.page, p.y]), [[0, 1, 60], [1, 1, 370], [2, 2, 60], [3, 2, 370]]);
    assert.equal(pages, 2);
    for (const p of placements) assert.ok(p.y >= rules.top && p.y + p.sliceHeight <= rules.pageHeight - rules.bottom, 'inside the margins');
});

test('paginate: a block taller than a page is cut into page-sized slices that continue on the next pages, and none of it is lost', () => {
    const { placements, pages } = paginate([blk(100, 'Intro'), blk(1500, 'Big'), blk(80, 'After')], rules);
    const big = placements.filter((p) => p.block === 1);
    // 100 + a 10 gap leaves 580 on page 1, more than a quarter page, so the tall block starts right there
    assert.deepEqual(big.map((p) => [p.page, p.y, p.sliceFrom, p.sliceHeight]), [[1, 170, 0, 580], [2, 60, 580, 690], [3, 60, 1270, 230]]);
    assert.equal(big.reduce((n, p) => n + p.sliceHeight, 0), 1500, 'every point of the block is placed');
    assert.deepEqual(placements.find((p) => p.block === 2), { block: 2, page: 3, y: 60 + 230 + 10, sliceFrom: 0, sliceHeight: 80 }, 'the next block follows the last slice');
    assert.equal(pages, 3);
    // with little room left (under a quarter page) it starts on a fresh page instead
    const tight = paginate([blk(600, 'Fills'), blk(1500, 'Big')], rules).placements.filter((p) => p.block === 1);
    assert.deepEqual(tight.map((p) => [p.page, p.y, p.sliceFrom]), [[2, 60, 0], [3, 60, 690], [4, 60, 1380]]);
});

test('paginate: snap moves a cut to a gap between lines, but never takes more than 40% off a slice, and whole blocks are never snapped', () => {
    const calls = [];
    const snap = (block, from, want) => { calls.push([block, from, want]); return want - 13; }; // a blank row 13 points above the page end
    const { placements } = paginate([blk(100, 'Intro'), blk(1500, 'Big')], rules, snap);
    const big = placements.filter((p) => p.block === 1);
    assert.deepEqual(big.map((p) => [p.sliceFrom, p.sliceHeight]), [[0, 567], [567, 677], [1244, 256]], 'each cut is 13 points earlier, and the next slice starts where the last ended');
    assert.equal(big.reduce((n, p) => n + p.sliceHeight, 0), 1500);
    assert.ok(calls.every(([b]) => b === 1), 'blocks that fit are not snapped');
    const greedy = paginate([blk(1500, 'Big')], rules, () => 1).placements;
    assert.ok(greedy[0].sliceHeight >= 690 * 0.6, 'a snap that asks for almost nothing is limited to 40% off');
});

test('paginate: empty and degenerate input is safe', () => {
    assert.deepEqual(paginate([], rules), { placements: [], pages: 1 });
    assert.deepEqual(paginate([blk(0), blk(-5)], rules).placements, []);
    assert.deepEqual(paginate([blk(690)], rules).placements, [{ block: 0, page: 1, y: 60, sliceFrom: 0, sliceHeight: 690 }], 'a block exactly one page tall is not sliced');
    assert.throws(() => paginate([blk(10)], { pageHeight: 100, top: 60, bottom: 50, gap: 0 }), /no room/);
});

test('contents: each titled block once, at the page where it begins, shifted for the cover; untitled blocks are left out', () => {
    const blocks = [blk(300, 'Overview'), blk(300), blk(1500, 'Detail'), blk(80, 'Notes')];
    const { placements } = paginate(blocks, rules);
    assert.deepEqual(contents(blocks, placements, 1), [{ title: 'Overview', page: 2 }, { title: 'Detail', page: 3 }, { title: 'Notes', page: 5 }]);
});

test('reportReference and formatStamp: a quotable reference and Malaysian time', () => {
    const ref = reportReference(new Date('2026-11-20T10:00:00Z'), () => 0.5);
    assert.equal(ref, 'PRV-20261120-888888');
    assert.equal(reportReference(new Date('2026-11-19T20:00:00Z'), () => 0), 'PRV-20261120-000000', 'the date is the date in Malaysia (04:00 on the 20th), as on the cover');
    assert.equal(myDate(new Date('2026-11-19T20:00:00Z')), '2026-11-20');
    assert.match(reportReference(new Date(), Math.random), /^PRV-\d{8}-[0-9A-F]{6}$/);
    assert.equal(formatStamp(new Date('2026-11-20T10:42:00Z')), '20 Nov 2026, 18:42 MYT');
});

test('reportFileName: safe on any file system, with accents and other scripts removed', () => {
    const d = new Date('2026-11-20T10:00:00Z');
    assert.equal(reportFileName('Claim Check Report', 'PRactitioners Malaysia', d), 'PRVAIL_Claim_Check_Report_PRactitioners_Malaysia_2026-11-20.pdf');
    assert.equal(reportFileName('Measure', undefined, d), 'PRVAIL_Measure_2026-11-20.pdf');
    assert.equal(reportFileName('../../etc/passwd', 'Caf\u00e9 \u4e2d\u6587 Co.', d), 'PRVAIL_etc_passwd_Cafe_Co_2026-11-20.pdf');
    assert.equal(reportFileName('', '', d), 'PRVAIL_Report_2026-11-20.pdf');
});

test('blockNodes: cards stay whole; a grid of cards is opened up one level; plain content is one block', () => {
    const n = (name, kids = [], card = false) => ({ name, kids, card });
    const kids = (x) => x.kids, isCard = (x) => x.card;
    const grid = n('grid', [n('c1', [], true), n('c2', [], true), n('c3', [], true)]);
    const tree = n('root', [n('header'), grid, n('c4', [], true)]);
    assert.deepEqual(blockNodes(tree, kids, isCard).map((x) => x.name), ['header', 'c1', 'c2', 'c3', 'c4']);
    assert.deepEqual(blockNodes(n('lonely'), kids, isCard).map((x) => x.name), ['lonely']);
    const single = n('root', [n('only', [], true)]);
    assert.deepEqual(blockNodes(single, kids, isCard).map((x) => x.name), ['only']);
});

// ---- the export in index.tsx ----
const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const exportFn = app.slice(app.indexOf('async function handleGenericPdfExport('), app.indexOf('Handles the content verification process.'));

test('the PDF export builds a report: cover with details and contents, running header and footer with page numbers, an "About this report" page', () => {
    for (const must of ["'Organisation'", "'Client'", "'Scope'", "'Generated'", "'Reference'", '<h2>Contents</h2>', 'About this report', 'Page ${p} of ${total}', 'Ref ${ref}', "pdf.text('PRVAIL', MARGIN + 25, 34)", 'MARGIN = 44, TOP = 64, BOTTOM = 48', 'pdf.line(MARGIN, PAGE_H - 36', 'pdf.setProperties', 'reportFileName(reportName, client, now)', 'paginate(blocks', 'snap']) {
        assert.ok(exportFn.includes(must), `the export includes ${must}`);
    }
    assert.ok(!exportFn.includes('canvas.width, canvas.height]'), 'no longer one giant page sized to the screenshot');
    assert.match(exportFn, /doc\.body\.classList\.remove\('dark'\)/, 'always printed in light colours');
    assert.match(exportFn, /querySelectorAll\('button, \.btn/, 'the buttons are left out of the report');
});

test('the PDF report never says which AI produced anything, and the "About" page is generic about AI', () => {
    assert.doesNotMatch(exportFn, /qwen|deepseek|llama|glm|gemma|moondream|cloudflare|workers ai|alibaba|anthropic|claude/i);
    assert.match(exportFn, /assigned automatically by AI from headlines/);
    assert.match(exportFn, /An AI opinion is not proof/);
    assert.match(exportFn, /no advertising value equivalents \(AVEs\)/);
});

test('every export button passes details for its report (a subtitle and notes for the last page), and the old report name is gone', () => {
    const calls = app.split('handleGenericPdfExport(').slice(2); // the first mention is the definition, the second is inside a comment
    assert.ok(app.includes("'Image Authenticity Report'"));
    assert.ok(!app.includes("'Deepfake Detection Report'"));
    assert.equal((app.match(/subtitle: '/g) || []).length >= 6, true, 'the callers say what each report is (the Briefing, Client Coverage, Claim Check and Visual Intelligence build their own data reports)');
    assert.ok(calls.length >= 6);
});

test('packPages: keeps blocks whole, starts a new sheet when one does not fit, and flags a block taller than a sheet', () => {
    assert.deepEqual(packPages([100, 200, 300], 700).pages, [[0, 1, 2]]);
    assert.deepEqual(packPages([400, 400, 100], 700).pages, [[0], [1, 2]]);
    const tall = packPages([200, 900, 100], 700);
    assert.deepEqual(tall.pages, [[0], [1], [2]]);
    assert.deepEqual(tall.tooTall, [1]);
    assert.deepEqual(packPages([], 700).pages, [[]]);
});

test('the PDF export measures on the drawn copy, flows the cover and About onto extra A4 sheets and clamps pictures inside the margins', () => {
    const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    assert.ok(app.includes('packPages'));
    assert.ok(app.includes('coverSheets.length + bodyPages + aboutSheets.length'));
    assert.ok(app.includes('PAGE_H - BOTTOM - pl.y'));
    assert.ok(app.includes('Math.min(contentW'));
});

// ---- rows: cards side by side on screen print side by side ----
const { rowGroups, unionRect } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const r = (left, top, width, height, title = '') => ({ left, top, width, height, title });

test('rowGroups: cards that share a row on screen are grouped, left to right; stacked cards stay separate', () => {
    // a KPI row of five tiles of different heights, then a full-width card, then a chart beside a sector list
    const rects = [r(0, 0, 300, 200, 'Net sentiment'), r(320, 0, 150, 160), r(490, 4, 150, 150), r(660, 0, 150, 170), r(830, 2, 150, 140),
        r(0, 220, 980, 120, 'Needs attention'), r(500, 360, 480, 300, 'Most covered sectors'), r(0, 360, 480, 320, 'Coverage by day')];
    assert.deepEqual(rowGroups(rects), [[0, 1, 2, 3, 4], [5], [7, 6]]);
    assert.deepEqual(rowGroups([r(0, 0, 100, 100), r(0, 95, 100, 100)]), [[0], [1]], 'touching by a few pixels is not the same row');
});

test('unionRect: one rectangle around a row, titled after its cards', () => {
    const u = unionRect([r(0, 360, 480, 320, 'Coverage by day'), r(500, 360, 480, 300, 'Most covered sectors')]);
    assert.deepEqual([u.left, u.top, u.width, u.height], [0, 360, 980, 320]);
    assert.equal(u.title, 'Coverage by day and Most covered sectors');
    assert.equal(unionRect([r(0, 0, 1, 1, 'A'), r(2, 0, 1, 1, 'B'), r(4, 0, 1, 1, 'C')]).title, 'A, B and more');
    assert.equal(unionRect([r(0, 0, 1, 1), r(2, 0, 1, 1)]).title, '');
});

test('PDF export: laid out at the live width, rows kept together, lone cards stretched, empty cards and animations left out', () => {
    const tsx = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    const fn = tsx.slice(tsx.indexOf('async function handleGenericPdfExport'), tsx.indexOf('// 2. Cut it into blocks'));
    assert.match(fn, /windowWidth: Math\.max\(320, window\.innerWidth\)/, 'same columns as the screen, so charts fit their cards');
    assert.match(fn, /measured = rowGroups\(m1\.nodes\)\.map\(\(row\) => unionRect\(/, 'a row prints as one strip');
    assert.match(fn, /row\.length !== 1 \|\| m1\.nodes\[row\[0\]\]\.width > full \* 0\.7/, 'a lone narrow card is stretched');
    assert.match(fn, /animation: none !important; transition: none !important/, 'no card caught half faded in');
    assert.match(fn, /No summary available/, 'an empty card is left out');
    assert.match(tsx, /Math\.min\(contentW \/ Math\.max\(1, m\.width\), baseScale \* 1\.08, 0\.8\)/, 'never enlarged into huge type');
});
