import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const W = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../workspace-ui.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));

test('headline entities are turned into the characters they stand for, and nothing else is touched', () => {
    assert.equal(W.decodeEntities('Minister&#039;s plan &#8211; explained'), "Minister's plan – explained");
    assert.equal(W.decodeEntities('Tom &amp; Jerry &quot;live&quot;'), 'Tom & Jerry "live"');
    assert.equal(W.decodeEntities('plain text & more'), 'plain text & more');
    assert.equal(W.decodeEntities('&#x2019;'), '’');
    assert.equal(W.decodeEntities('&#99999999;'), '&#99999999;', 'an impossible code point is left as written');
});

test('the screens are reshaped by moving what the renderers drew, never by rewriting it, and each step is idempotent', () => {
    const src = read('../workspace-ui.ts');
    assert.ok(!/innerHTML/.test(src), 'no markup is written here');
    for (const id of ['veritas-claim-view', 'aegis-scenario-view', 'amplify-composer-view', 'engage-newsroom-view', 'outreach-contacts-view', 'measure-indicators-view', 'measure-methodology-view', 'outreach-pitches-view'])
        assert.ok(src.includes(`'${id}'`), id);
    assert.match(src, /if \(view\.querySelector\(':scope \.ws-split'\)\) return;/);
    assert.match(src, /if \(view\.querySelector\(':scope \.ws-tabs'\)\) return;/);
    assert.match(read('../index.tsx'), /initWorkspaceUi\(\);/);
});

test('the workspace layout rules: light fields, 45/55 and 40/60 studios, a six-column AMEC board, scrolling columns, and a phone carousel for the pitch board', () => {
    const css = read('../index.css');
    assert.match(css, /html\[data-theme="light"\] #app-container :is\(textarea, input:not/);
    assert.match(css, /\.ws-split--45 \{ grid-template-columns: 45fr 55fr; \}/);
    assert.match(css, /\.ws-split--40 \{ grid-template-columns: 40fr 60fr; \}/);
    assert.match(css, /\.amec-board \{ grid-template-columns: repeat\(6, minmax\(0, 1fr\)\); \}/);
    assert.match(css, /\.pcol__body \{ max-height: 620px; overflow-y: auto;/);
    assert.match(css, /scroll-snap-type: x mandatory/);
    assert.match(css, /#aegis-reputation-view \.rep-groups \{ max-height: 680px; overflow-y: auto;/);
});

test('the second pass: sector inspector, recent images strip, Composer import, stage tabs, tone filters and the contacts bar', () => {
    const src = read('../workspace-ui.ts');
    for (const id of ['nusapulse-insights-view', 'signal-image-analysis-view', 'aegis-reputation-view'])
        assert.ok(src.includes(`'${id}'`), id);
    for (const fn of ['sectorInspector', 'recentStrip', 'newsroomImport', 'scenarioStages', 'reputationTone', 'contactsBar'])
        assert.match(src, new RegExp('function ' + fn + '[(]'), fn);
    assert.match(src, /Recent analyzed images/);
    assert.match(src, /Import from Composer/);
    assert.match(src, /\['neg', 'Negative'\], \['rev', 'Reviewed'\]/);
    assert.match(src, /\['needs', 'Needs check'\], \['email', 'With email'\]/);
    const css = read('../index.css');
    assert.match(css, /\.ws-split--60 \{ grid-template-columns: 60fr 40fr; \}/);
    assert.match(css, /\.ct-bar \{[^}]*position: sticky/);
    assert.match(css, /#app-container textarea \+ \.voice \{/);
});

test('the header has a status dot fed by /api/health and a download-everything button using the owner export', () => {
    const src = read('../topbar.ts');
    assert.match(src, /\/api\/health/);
    assert.match(src, /\/api\/org-data/);
    assert.match(src, /Download all data/);
    // The dot is not the only signal: a word beside it says Live, Slow or Down.
    assert.match(src, /tb-status__text/);
    assert.match(read('../index.css'), /\.tb-status__text \{[^}]*font-size/);
    assert.match(read('../index.tsx'), /initTopbar\(\);/);
});

test('the 3R badge explains itself on touch, and the fused metric carries its range', () => {
    const src = read('../topbar.ts');
    assert.match(src, /tb-r3-pop/, 'a tap opens an explanation');
    assert.match(src, /aria-expanded/, 'the badge says whether the explanation is open');
    assert.match(src, /race, religion and royalty/);
    const tsx = read('../index.tsx');
    assert.match(tsx, /fused_sentiment: 'Combined net sentiment, news \+ WhatsApp \(-100 to \+100\)'/);
    assert.match(tsx, /Net sentiment runs from −100 \(all negative\) to \+100 \(all positive\)/);
    assert.match(read('../functions/_lib/intel.js'), /fused_sentiment: 'Combined net sentiment, news \+ WhatsApp \(-100 to \+100\)'/);
});

test('Monitor has filter chips with saved views, a bulk toolbar and J / K stepping', () => {
    const src = read('../workspace-ui.ts');
    assert.match(src, /function monitorWorkspace[(]/);
    assert.match(src, /function bulkBar[(]/);
    for (const label of ['Save view', 'Export CSV', 'Export Markdown', 'Clear selection', 'Set sentiment']) assert.ok(src.includes(label), label);
    assert.match(src, /e\.key !== 'j' && e\.key !== 'k'/);
    assert.match(read('../index.css'), /\.bulkbar \{[^}]*position: fixed/);
});

test('the evidence drawer opens from KPI tiles, sector and outlet bars and the map, listing stored headlines with their links', () => {
    const d = read('../evidence-drawer.ts');
    assert.match(d, /\/api\/feed/);
    assert.match(d, /AI estimate/);
    assert.match(d, /Open all in Monitor/);
    assert.ok(!/innerHTML/.test(d), 'built with text nodes only');
    const idx = read('../index.tsx');
    assert.equal((idx.match(/openEvidenceDrawer\(/g) || []).length >= 4, true);
    assert.match(read('../index.css'), /\.evd \{[^}]*width: 480px/);
});

test('Settings are four tabs, Campaigns & Tasks creation sits in drawers, and the top voices and phone outlet rows open the evidence drawer', () => {
    const src = read('../workspace-ui.ts');
    for (const label of ['General & Plan', 'Team & Access', 'Security & Sessions', 'Audit Log', '+ New Task', 'New Campaign', 'Request Approval']) assert.ok(src.includes(label), label);
    const idx = read('../index.tsx');
    assert.equal((idx.match(/data-evidence-source=/g) || []).length >= 2, true);
});

test('Monitor gets a facet rail for sentiment, language and sectors, and Client Coverage gets selectable mentions', () => {
    const src = read('../workspace-ui.ts');
    assert.match(src, /function facetRail[(]/);
    assert.match(src, /function coverageSelect[(]/);
    assert.ok(src.includes('Language (estimated)') && src.includes('Top sectors') && src.includes('Saved views'));
    assert.match(read('../index.css'), /grid-template-columns: 240px minmax\(0, 42fr\) minmax\(0, 58fr\)/);
});

test('AMEC: the framework is laid out as the AMEC template (preparation, implementation, insights), AVE names are refused, and the balance check reads the manual advice', async () => {
    const { aveTerm } = await import('../functions/_lib/amecrules.js');
    const { balanceCheck } = W;
    assert.equal(aveTerm('Earned media value of the launch'), 'Earned media value');
    assert.equal(aveTerm('Total AVE'), 'AVE');
    assert.equal(aveTerm('EMV per article'), 'EMV');
    assert.equal(aveTerm('PR value'), 'PR value');
    assert.equal(aveTerm('Pace of enquiries, save the date, brand awareness'), null, 'ordinary words are not caught');
    assert.ok(balanceCheck({}).notes[0].includes('No measures entered'));
    assert.ok(balanceCheck({ input: 2, activity: 2 }).notes.length >= 3, 'only inputs and activities');
    assert.deepEqual(balanceCheck({ outtake: 1, outcome: 2, impact: 1 }).notes, []);
    assert.ok(balanceCheck({ outcome: 5, impact: 4 }).notes.some((n) => n.includes('4 to 6')));
    const w = (await import('node:fs')).readFileSync(new URL('../workspace-ui.ts', import.meta.url), 'utf8');
    for (const label of ['Preparation: align objectives', 'Implementation: activity, outputs', 'Measurement & insights']) assert.ok(w.includes(label), label);
});

test('the newsroom: Edit opens the release panel, a redraw drops a stale overlay, the chosen tab is kept, and a new newsroom opens on its settings', () => {
    const ws = read('../workspace-ui.ts'), app = read('../index.tsx');
    assert.match(ws, /card\.addEventListener\('ws-open', open\)/);
    assert.match(ws, /if \(!view\.querySelector\('\.ws-drawer\.is-open'\)\) view\.classList\.remove\('ws-drawer-open'\)/);
    assert.match(ws, /remember: 'nrTab', start: v\.dataset\.nrSetup === '1' \? 2 : 0/);
    assert.match(app, /new CustomEvent\('ws-open'\)/);
    assert.match(app, /owner && room && x\.status !== 'published'/);
});

test('the newsroom: a client picker and filter, the client named on each release, and an AI draft through the Composer service', () => {
    const app = read('../index.tsx'), api = read('../functions/api/newsroom.js');
    assert.match(api, /cl\.name AS client_name/);
    assert.match(api, /cl\.org_id = p\.org_id/);
    assert.match(api, /clientName: p\.client_name \|\| null/);
    assert.match(app, /id="nr-filter"/);
    assert.match(app, /clientId: val\('nr-client'\) \|\| null/);
    assert.match(app, /call\('\/api\/draft', 'POST', \{ brief, language: val\('nr-lang'\), format: 'press', variants: 1/);
    assert.match(app, /check every line before you send it for approval/);
});
