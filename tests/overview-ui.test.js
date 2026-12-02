import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const src = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a > 0 && b > a, from); return src.slice(a, b); };
const code = transformSync(`const escapeHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');\n${cut('function headlineActions(', '/** Wires the headline action buttons')}\nexport { headlineActions };`, { loader: 'ts', format: 'esm' }).code;
const { headlineActions } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

test('headline actions: preserve module handoffs and add evidence-linked task creation when a source URL exists', () => {
    const html = headlineActions('Bank Negara holds rate', 'https://example.com/story?a=1&b=2');
    assert.match(html, /^<details class="headline-menu"><summary>Actions<\/summary>/);
    for (const attr of ['data-action-claim', 'data-action-search', 'data-action-pitch', 'data-action-risk']) assert.match(html, new RegExp(`${attr}="Bank Negara holds rate"`));
    for (const label of ['Check as claim', 'Find coverage', 'Draft a pitch', 'Plan a response']) assert.ok(html.includes(label));
    assert.match(html, /data-action-task-title="Bank Negara holds rate"/);
    assert.match(html, /data-action-task-url="https:\/\/example\.com\/story\?a=1&amp;b=2"/);
    assert.match(html, /aria-label="Create follow-up task: Bank Negara holds rate">Create follow-up task/);
    assert.doesNotMatch(headlineActions('Headline without a source URL'), /data-action-task/);
    assert.doesNotMatch(headlineActions('Unsafe source', 'javascript:alert(1)'), /data-action-task/);
    assert.doesNotMatch(html, / \u00b7 /, 'no dot-separated link strings');
    assert.doesNotMatch(headlineActions('<img src=x onerror=alert(1)>', 'https://example.com'), /<img/, 'the headline is escaped');
});

test('headline task handoff pre-fills Workspace but leaves task submission to the user', () => {
    const wiring = cut('/** Wires the headline action buttons', 'function renderClaimCheckView()');
    assert.match(wiring, /data-action-task-title\]\[data-action-task-url\]/);
    assert.match(wiring, /goToAndFill\('workspace-workflow-view'/);
    assert.match(wiring, /taskTitle\.value = `Review coverage: \$\{title\}`\.slice\(0, 200\)/);
    assert.match(wiring, /taskLink\.value = url/);
    assert.doesNotMatch(wiring, /wf-t-add|\/api\/tasks/, 'the handoff does not submit the task');
});

test('dashboard: trend and sectors come first, then the headlines beside voices and the trust card, with a remembered "Hide Other" filter', () => {
    // the page is a React component now (src/dashboard/BriefingDashboard.tsx)
    const comp = fs.readFileSync(new URL('../src/dashboard/BriefingDashboard.tsx', import.meta.url), 'utf8');
    const page = comp.slice(comp.indexOf('export function BriefingDashboard'));
    const order = ['Latest headlines', 'Is this escalating?', 'Who is driving it?', 'Coverage & trust'].map((t) => page.indexOf(t));
    assert.ok(order.every((i) => i > 0) && order.every((v, i) => i === 0 || v > order[i - 1]), 'headlines beside the map, then escalation, drivers, trust');
    assert.match(page, /className="dash-headlines border-t/);
    assert.match(page, /id="dash-hide-other" defaultChecked=\{p\.hideOther\}/);
    assert.match(src, /localStorage\.setItem\('prvail\.dash\.hideOther'/);
});

test('dashboard: chart axis text uses a resolved colour (ApexCharts does not read CSS variables) and whole-number ticks', () => {
    const fn = cut('async function renderDashboardView()', '// --- LIVE-DATA MODULES');
    assert.match(fn, /const axisColor = themeColor\('--text-secondary'/);
    assert.doesNotMatch(fn, /colors: 'var\(--text-secondary\)'/, 'no chart option relies on a CSS variable');
    assert.match(fn, /tickAmount: 4/);
    assert.match(fn, /formatter: wholeNumber/);
});

test('dashboard: the start checklist invites setting an objective, and the theme button is framed like the other header buttons', () => {
    assert.match(src, /Set a measurable objective/);
    assert.match(css, /\.header__actions \.btn--icon \{ border: 1px solid var\(--border-color\)/);
});
