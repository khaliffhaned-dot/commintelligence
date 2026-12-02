import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const tsx = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const start = tsx.indexOf('async function renderDashboardView');
const body = tsx.slice(start, tsx.indexOf('// RAG query', start));
// The page markup is a React component (src/dashboard/BriefingDashboard.tsx); the data and rules stay in index.tsx.
const comp = fs.readFileSync(new URL('../src/dashboard/BriefingDashboard.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('the executive briefing opens with a rule-based status, needs-attention items and a social buzz card', () => {
    assert.match(comp, /Executive Briefing<\/h2>/);
    assert.match(body, /status: \{ k: status\.k, label: status\.label \}/);
    for (const label of ["'Collecting data'", "'Needs attention'", "'Favourable'", "'Stable'"]) assert.ok(body.includes(label), label);
    assert.match(comp, /A rule over the stored coverage, not an AI opinion/, 'says it is a rule, not an AI opinion');
    assert.ok(comp.includes('Pinned alerts</div>'), 'the pinned alerts sit in the live card, apart from the headline stream');
    assert.match(comp, /Social buzz\s*\n\s*<span className="text-\[11px\] font-normal text-slate-400">by<\/span>/, 'credited to LunarCrush by its own logo');
});

test('social buzz uses the existing LunarCrush route only when asked (each check costs a credit) and never for free-typed topics', () => {
    assert.ok(tsx.includes("/api/social-pulse?clientId=${encodeURIComponent(socialClient.id)}"));
    assert.ok(!/social-pulse[^`]*term=/.test(body), 'the client name is the only topic the page asks for');
    assert.match(comp, /Each check uses one credit and is reused for 30 minutes/);
    assert.ok(comp.includes('id="dash-social-go"'), 'a button, not an automatic call on load');
});

test('the briefing exports as its own data report (not a capture of the screen); the other exports keep bookmarks and page numbers', () => {
    assert.ok(!body.includes("handleGenericPdfExport('dash-export-content', 'dash-export-pdf'"));
    assert.ok(tsx.includes('buildBriefingPdf(jspdf.jsPDF, model)'));
    assert.equal((comp.match(/data-no-pdf|noPdf/g) || []).length >= 3, true, 'map, document search and the check button are left out');
    assert.match(tsx, /outline\.add\(null, reportName/);
    assert.match(tsx, /Page \$\{p\} of \$\{total\}/);
});

test('no CSS colour function that the PDF library cannot read is used on the exported KPI tiles', () => {
    const tiles = css.split('\n').filter((l) => /#app-container \.dash-top \.kpi(::before|::after)?\b/.test(l));
    assert.ok(tiles.length > 0);
    assert.ok(tiles.every((l) => !/color-mix\(|oklch\(|oklab\(/.test(l)), 'html2canvas 1.4.1 cannot parse these');
});
