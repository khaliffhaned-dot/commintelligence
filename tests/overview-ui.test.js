import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const src = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a > 0 && b > a, from); return src.slice(a, b); };
const code = transformSync(`const escapeHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');\n${cut('function headlineActions(', '/** Wires the headline action buttons')}\nexport { headlineActions };`, { loader: 'ts', format: 'esm' }).code;
const { headlineActions } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

test('headline actions: one quiet "Actions" control per headline, with all four actions still wired by the same attributes', () => {
    const html = headlineActions('Bank Negara holds rate');
    assert.match(html, /^<details class="headline-menu"><summary>Actions<\/summary>/);
    for (const attr of ['data-action-claim', 'data-action-search', 'data-action-pitch', 'data-action-risk']) assert.match(html, new RegExp(`${attr}="Bank Negara holds rate"`));
    for (const label of ['Check as claim', 'Find coverage', 'Draft a pitch', 'Plan a response']) assert.ok(html.includes(label));
    assert.doesNotMatch(html, / \u00b7 /, 'no dot-separated link strings');
    assert.doesNotMatch(headlineActions('<img src=x onerror=alert(1)>'), /<img/, 'the headline is escaped');
});

test('dashboard: layout puts trend and sectors together, headlines beside a sticky trust card, with a remembered "Hide Other" filter', () => {
    const grid = cut('<div class="dash-grid">\n                    <div class="card dash-wide"><div class="card__header"><h3>Coverage and net sentiment by day', '</div>`;');
    const order = ['Coverage and net sentiment by day', 'Most covered sectors', 'Latest headlines', 'Coverage &amp; trust'].map((t) => grid.indexOf(t));
    assert.ok(order.every((i) => i > 0) && order.every((v, i) => i === 0 || v > order[i - 1]), 'trend, sectors, headlines, trust');
    assert.match(grid, /class="card dash-wide dash-headlines"/);
    assert.match(grid, /class="card dash-sticky"/);
    assert.match(grid, /id="dash-hide-other"/);
    assert.match(src, /localStorage\.setItem\('prvail\.dash\.hideOther'/);
    assert.match(css, /\.dash-sticky \{ position: sticky; top: 1rem; \}/);
});

test('dashboard: chart axis text uses a resolved colour (ApexCharts does not read CSS variables) and whole-number ticks', () => {
    const fn = cut('async function renderDashboardView()', '// --- LIVE-DATA MODULES');
    assert.match(fn, /const axisColor = themeColor\('--text-secondary'/);
    assert.doesNotMatch(fn, /colors: 'var\(--text-secondary\)'/, 'no chart option relies on a CSS variable');
    assert.match(fn, /tickAmount: 4/);
    assert.match(fn, /formatter: wholeNumber/);
});

test('dashboard: the objectives card invites setting one, and the theme button is framed like the other header buttons', () => {
    assert.match(src, /Set your first objective/);
    assert.match(css, /\.header__actions \.btn--icon \{ border: 1px solid var\(--border-color\)/);
});
