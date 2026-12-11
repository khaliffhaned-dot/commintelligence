import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
const tw = fs.readFileSync(new URL('../src/tailwind.css', import.meta.url), 'utf8');
const comp = fs.readFileSync(new URL('../src/dashboard/BriefingDashboard.tsx', import.meta.url), 'utf8');
const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const page = comp.slice(comp.indexOf('export function BriefingDashboard'));
const at = (s) => { const i = page.indexOf(s); assert.ok(i > 0, `has ${s}`); return i; };
const dep = (n) => (pkg.dependencies || {})[n] || (pkg.devDependencies || {})[n] || '';

test('the Executive Briefing is a React 19 component styled with Tailwind, rendered synchronously so the charts find their elements', () => {
    assert.match(dep('react'), /19\./);
    assert.match(dep('react-dom'), /19\./);
    assert.match(app, /import \{ createRoot, type Root \} from 'react-dom\/client';/);
    assert.match(app, /flushSync\(\(\) => root\.render\(node\)\)/, 'synchronous, so the chart code that follows finds #dash-trend-chart');
    assert.match(app, /renderReact\(container, <BriefingDashboard \{\.\.\.briefing\} \/>\);/);
    assert.ok(!app.includes('container.innerHTML = `<div id="dash-export-content">'), 'the old HTML template is gone');
    assert.match(tw, /@custom-variant app-dark \(&:where\(\[data-theme=dark\], \[data-theme=dark\] \*\)\);/, 'dark follows the app switch');
});

test('reads top to bottom: status, the four KPIs, the week in words, the map beside the live list, the two diagnostic charts, outlets and voices, then social buzz, share of voice and trust', () => {
    const order = ['role="status"', '<GetStarted', 'data-kpi-row', 'id="dash-ai-summary"', 'id="dash-topics-body"', 'id="dash-region-map"', 'className="dash-live ', 'id="dash-live-alerts"', 'className="dash-headlines',
        'id="dash-trend-chart"', 'id="dash-sector-chart"', 'id="dash-outlet-chart"', 'id="dash-voices-body"', 'id="dash-social-body"', 'id="dash-sov-body"', 'title="Coverage & trust"'];
    const pos = order.map(at);
    pos.forEach((p, i) => i && assert.ok(p > pos[i - 1], order[i] + ' comes after ' + order[i - 1]));
    assert.ok(!page.includes('id="rag-query"'), 'document questions moved off the briefing: V.Ai is its own view');
});

test('the measures media teams expect: a spike flag on the trend, and share of voice against the watchlist competitors', () => {
    assert.match(app, /const spikeIdx = \(\(\) => \{/);
    assert.match(app, /median > 0 && max >= 20 && max >= 2 \* median/, 'a spike needs a real baseline, not one quiet day');
    assert.match(page, /Spike: \{p\.spike\.label\}/);
    assert.match(app, /\/api\/client-coverage\?clientId=\$\{encodeURIComponent\(socialClient\.id\)\}&days=7/);
    assert.match(app, /Add competitors to this client’s watchlist to compare share of voice\./);
    assert.match(app, /Reach is not counted: audience figures for Malaysian outlets are not available\./, 'no invented reach or AVE');
});

test('the first-run walkthrough opens once, for a new workspace only, and the checklist stays on the page', () => {
    const gs = fs.readFileSync(new URL('../src/dashboard/GetStarted.tsx', import.meta.url), 'utf8');
    assert.match(gs, /const TOUR_KEY = 'prvail\.dash\.start\.tour';/);
    assert.match(gs, /useState\(\(\) => todo\.length > 0 && !seen\(\)\)/, 'only when something is left to do and it has not been seen');
    assert.match(gs, /return localStorage\.getItem\(TOUR_KEY\) === '1'; \} catch \{ return true; \}/, 'storage blocked: never nag');
    assert.match(gs, /onCancel=\{\(e\) => \{ e\.preventDefault\(\); close\(\); \}\}/, 'Escape closes it for good');
    assert.match(page, /<GetStarted steps=\{p\.startSteps\} onGo=\{p\.onStartGo\}/);
    assert.match(app, /startSteps, onStartGo: \(view: string\) =>/);
});

test('the workspace rows: 65/35 narrative, 60/40 map and live list (equal height, filters, footer link), 50/50 diagnostics, 50/50 outlets and voices', () => {
    assert.match(page, /lg:grid-cols-\[65fr_35fr\]/, 'the AI summary takes 65% and the topics 35%');
    assert.match(page, /role="tablist" aria-label="The week in words"/, 'one tabbed card on a phone');
    assert.match(page, /lg:grid-cols-\[60fr_40fr\] lg:items-stretch/, 'the map and the live list');
    const mi = page.indexOf('title="Where the coverage is"');
    const card = page.slice(page.lastIndexOf('<Card', mi), page.indexOf('</Card>', mi));
    assert.match(card, /\[--dash-map-h:260px\] md:\[--dash-map-h:360px\] lg:\[--dash-map-h:460px\]/, '260px on a phone, taller as the screen grows');
    assert.ok(!card.includes('dash-topics-body'), 'the keywords are not inside the map card');
    const live = page.slice(page.indexOf('<aside className="dash-live'), page.indexOf('</aside>', page.indexOf('<aside className="dash-live')));
    assert.match(live, /lg:\[contain:size\]/, 'as tall as the map, never taller');
    assert.match(live, /min-h-0 flex-1 overflow-y-auto overscroll-contain/, 'scrolls inside the card');
    for (const l of ["'All'", "'Negative'", "'EN'", "'BM'", "'中文'", "'தமிழ்'"]) assert.ok(live.includes(l), 'filter pill ' + l);
    assert.match(live, /Open in Monitor →/);
    assert.match(live, /sticky bottom-0/, 'the link stays in view');
    assert.ok(live.indexOf('Pinned alerts') < live.indexOf('Latest headlines'), 'pinned alerts first, then the headline stream');
    assert.ok(live.includes('id="dash-live-alerts"') && live.includes('id="dash-hide-other"'));
    const diag = page.slice(page.indexOf('        diagnostics: ('), page.indexOf('        writers: ('));
    assert.match(diag, /grid grid-cols-1 gap-6 md:grid-cols-2/);
    assert.ok(diag.indexOf('Is this escalating?') < diag.indexOf('Who is driving it?'));
    const wri = page.slice(page.indexOf('        writers: ('), page.indexOf('        audit: ('));
    assert.match(wri, /md:grid-cols-2/);
    assert.ok(wri.indexOf('Who is writing') < wri.indexOf('Top voices this week'), 'outlets beside voices');
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    assert.match(css, /#app-container #dash-region-map \{ height: var\(--dash-map-h, 260px\) !important; \}/, 'the older fixed heights no longer win');
    assert.match(css, /\.dash-live\[data-filter="neg"\] \.dash-headline:not\(\[data-sent="Negative"\]\)/, 'the pills filter by CSS, so a redrawn list keeps its filter');
    assert.match(comp, /max-w-\[1600px\] flex-col gap-6/, 'a wide page');
});

test('what needs a decision is inside the key numbers it is about, not in a list of its own', () => {
    assert.ok(!comp.includes('ActionQueue') && !comp.includes('What needs you'), 'no separate section');
    assert.ok(!/BLOCK_IDS = \['actions'/.test(comp), 'and it is not a block a person can move');
    assert.match(comp, /function TileActions\(\{ actions, onAction \}: \{ actions: Action\[\]; onAction: \(a: Action\) => void \}\)/);
    assert.match(comp, /\<TileActions actions=\{actions\} onAction=\{onAction\} \/>/);
    assert.equal((comp.match(/<TileActions /g) || []).length, 2, 'in both kinds of tile');
    assert.match(comp, /data-goto="" data-no-pdf aria-label="Needs you"/, 'a click on a line does not also open the tile, and the lines stay out of the PDF');
    assert.match(comp, /const mine = \(id: string\) => p\.actions\.filter\(\(a\) => a\.tile === id\)/, 'each tile shows its own lines');
    for (const id of ['articles', 'negative', 'sector']) assert.match(comp, /actions=\{mine\(id\)\}/, id);
});

test('exactly four KPI tiles: net sentiment, articles in 24 hours, negative share, top named sector', () => {
    assert.match(comp, /<LeadTile lead=\{p\.lead\} onEvidence=\{onEvidence\} actions=\{mine\('net'\)\} onAction=\{p\.onAction\} \/>/);
    assert.match(comp, /\(\['articles', 'negative', 'sector'\] as const\)/, 'three more tiles, so four');
    const i = app.indexOf('const briefing: BriefingProps');
    const kpis = app.slice(app.indexOf('kpis: [', i), app.indexOf('watchHtml, otherCount,', i));
    assert.ok(kpis.length > 100 && kpis.length < 3000, 'the KPI list, and nothing after it');
    assert.equal((kpis.match(/\{ label: '[^']+', value: /g) || []).length, 3, 'three tiles beside the lead one');
    for (const t of ['Articles in the last 24 hours', 'Negative share', 'Top sector']) assert.ok(kpis.includes(`label: '${t}'`), t);
    assert.ok(!kpis.includes('Objectives met'));
    assert.match(kpis, /value: namedSectors\[0\] \? namedSectors\[0\]\.name/, 'the tile skips general news tagged Other');
    // compact tiles of one height: four across from the large breakpoint up, two on a tablet, one on a phone
    assert.match(page, /grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4/, 'the responsive strip: a 2x2 grid on a phone, four across on a desktop');
    assert.match(comp, /kpi--alive @container group flex min-h-\[120px\]/, 'at least 120px, equal height from the grid');
    assert.ok(!/<div className="grid grid-cols-4/.test(page), 'no fixed four-up row any more');
    assert.equal((comp.match(/kpi--alive @container/g) || []).length, 2, 'both kinds of tile are containers');
    assert.match(comp, /\[font-size:clamp\(1\.15rem,13cqi,2rem\)\]/, 'the figure scales with the tile');
    assert.match(comp, /@max-\[13rem\]:hidden/, 'the sparkline goes first');
    assert.match(comp, /@max-\[9\.5rem\]:hidden/, 'then the sentence under the figure');
});

test('one title per idea: no card repeats another card’s name', () => {
    const titles = [...page.matchAll(/title="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(titles.length >= 5);
    assert.equal(new Set(titles).size, titles.length, `repeated card titles: ${titles.join(', ')}`);
    assert.match(page, /AI summary of the day/, 'the AI card says it is the AI one');
    assert.equal((page.match(/This week at a glance/g) || []).length, 0, 'the rules card gave its place to share of voice');
});

test('no dual-axis chart, and each chart answers one question: tone by day as stacked areas, sector tone as diverging bars, outlets as a donut', () => {
    const fn = app.slice(app.indexOf("make('dashTrend'"), app.indexOf('// RAG query'));
    assert.ok(fn.length > 100);
    assert.ok(!/opposite: true/.test(fn), 'no second y-axis');
    assert.match(fn, /type: 'area', height: 280, stacked: true/, 'smooth stacked areas split by tone, so the shift shows in the colours');
    assert.ok(!app.includes("make('dashNet'"), 'the net-sentiment line was folded into the columns');
    assert.match(app, /colors: \{ ranges: \[\{ from: -100, to: -1, color: PAL\.neg \}, \{ from: 0, to: 0, color: PAL\.neu \}, \{ from: 1, to: 100, color: PAL\.pos \}\] \}/, 'sector bars are vermilion left of zero, teal right');
    assert.match(app, /r\.total >= MIN_SECTOR_SAMPLE/, 'a sector with too few articles has no bar');
    assert.match(app, /categories: sectorNet\.map\(\(r\) => `\$\{r\.name\} \(\$\{r\.total\}\)`\)/, 'the count is in the label');
    assert.match(app, /make\('dashOutlets', '#dash-outlet-chart'/);
});

test('colours keep one meaning: emerald positive, slate neutral, coral negative, indigo for AI, one deep slate for volume that is not sentiment', () => {
    assert.match(app, /pos: '#10B981', neu: '#94A3B8', neg: '#EF4444'/);
    assert.match(app, /volume: isDark \? '#94A3B8' : '#334155'/, 'outlets and voices are one colour, not a rainbow');
    assert.match(app, /ai: '#6366F1'/);
    assert.ok(!app.includes('OUTLET_HUES'), 'the per-outlet rainbow is gone');
    assert.match(app, /return net > 5 \? '#10B981' : net < -5 \? '#EF4444' : '#94A3B8';/, 'map bubbles use the same three');
    assert.match(page, /border-t-indigo-500!/, 'the AI summary card carries the AI colour');
    assert.match(page, /' Not shown either: ' \+ p\.otherCount/);
});

test('every element the chart, map and button code looks up is still on the page', () => {
    for (const id of ['dash-export-pdf', 'dash-live-alerts', 'dash-trend-chart', 'dash-outlet-chart', 'dash-ai-summary', 'dash-sector-chart', 'dash-region-map',
        'dash-topics-body', 'dash-voices-body', 'dash-hide-other', 'dash-social-body', 'dash-social-go', 'dash-sov-body', 'dash-export-content'])
        assert.ok(comp.includes(`id="${id}"`), id);
    for (const cls of ['dash-attention', 'dash-headlines', 'dash-list', 'kpi--alive']) assert.ok(comp.includes(cls), cls);
    // Needs attention lives in the live card on the right, not in the third tile: a long list there cannot stretch the top row
    assert.match(comp, /<section className="dash-attention [^"]*" data-goto="">/);
    assert.ok(!comp.slice(comp.indexOf('function KpiTile'), comp.indexOf('function LeadTile')).includes('dash-attention'), 'and the tile no longer carries it');
});

test('the map is one tilted 3D map of the whole country (MapLibre, OpenFreeMap), not separate panes', () => {
    const city = fs.readFileSync(new URL('../city-map.ts', import.meta.url), 'utf8');
    assert.match(city, /id: 'dash-region-map', bounds: \[\[99\.3, 0\.6\], \[119\.5, 7\.6\]\], belongs: \(\) => true/, 'the whole country in one frame');
    assert.equal((city.match(/id: 'dash-region-map/g) || []).length, 1, 'one map element');
    assert.match(city, /STYLE_URL = 'https:\/\/tiles\.openfreemap\.org\/styles\/liberty'/, 'OpenStreetMap data, no API key');
    const dashMap = app.slice(app.indexOf('// Where the coverage is, in 3D'), app.indexOf('if (appState.charts.dashMix)'));
    assert.ok(dashMap.length > 200, 'found the dashboard map block');
    assert.ok(!/arcgisonline|World_Imagery|tile\.openstreetmap\.org|L\.map|L\.tileLayer/.test(city + dashMap), 'no satellite imagery, no street-map tile server and no Leaflet on the dashboard map any more');
    assert.match(city, /pitch: COUNTRY_VIEW\.pitch/, 'tilted');
    assert.match(city, /cooperativeGestures: true/, 'the page scrolls past the map instead of zooming it');
    assert.match(city, /maplibregl\.setWorkerUrl\(workerUrl\)/, 'the worker is handed over: a bundler cannot find it on its own');
    assert.ok(!comp.includes('dash-region-map-east'), 'no second pane on the page');
    assert.match(app, /mountCityMaps\(\{ rows: regions\.filter/, 'drawn from the regions the API returns');
});

test('choosing a region opens its headlines and flies into its main city in 3D; closing the popup, or Back, flies out', () => {
    const city = fs.readFileSync(new URL('../city-map.ts', import.meta.url), 'utf8');
    assert.match(city, /CITY_CAMERA = \{ zoom: 15\.1, pitch: 63, bearing: -28, duration: 2600 \}/, 'a steep, close view where the buildings stand up');
    assert.match(city, /map\.flyTo\(\{ center: \[c\.lng, c\.lat\], \.\.\.CITY_CAMERA/);
    assert.match(city, /map\.once\('moveend'[^]*?new maplibregl\.Popup/, 'the headlines open over the city once the camera arrives');
    assert.match(city, /popup\.on\('close', \(\) => \{ if \(!back\.hidden\) fitCountry\(\); \}\)/, 'closing the popup flies back out');
    assert.match(city, /back\.addEventListener\('click'/, 'and so does Back');
    for (const r of ['Kuala Lumpur', 'Selangor', 'Pulau Pinang', 'Johor', 'Sarawak', 'Sabah']) assert.match(city, new RegExp("'?" + r + "'?: \\{ city: '"), r + ' has a city to fly to');
});

test('the LunarCrush credit is its own logo, kept with its source and terms', () => {
    assert.match(comp, /src="\/logos\/lunarcrush-dark\.svg" alt="LunarCrush"/);
    assert.match(comp, /src="\/logos\/lunarcrush-white\.svg" alt="LunarCrush"/);
    for (const f of ['lunarcrush-dark.svg', 'lunarcrush-white.svg']) {
        const svg = fs.readFileSync(new URL('../public/logos/' + f, import.meta.url), 'utf8');
        assert.ok(svg.startsWith('<svg'), f);
        assert.ok(!/<script|onload=|javascript:/i.test(svg), `${f} carries no script`);
    }
    assert.match(fs.readFileSync(new URL('../public/logos/README.txt', import.meta.url), 'utf8'), /lunarcrush-dark\.svg and lunarcrush-white\.svg/);
});

test('the landing hero is the plain one underneath: no glass panel and no canvas of its own', () => {
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    assert.ok(!css.includes('hero-drift') && !css.includes('.hero-bg'), 'the glass and the drifting fields are gone');
    assert.ok(!app.includes("className = 'hero-bg'"), 'and so is the canvas the hero used to mount');
});

test('the landing mark shows the full name PRVAIL, with the V in teal', () => {
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.match(html, /<div class="landing-logo" aria-label="PRVAIL">PR<span class="wm-v" aria-hidden="true">V<\/span>Ai<span aria-hidden="true">L<\/span><\/div>/, 'screen readers hear the full name as one word');
    assert.match(css, /body #landing-page \.landing-logo \{[^}]*font-size: 1\.5rem !important;/, 'the full name shows at header size');
    assert.match(css, /body #landing-page \.landing-logo \.wm-v \{[^}]*color: var\(--lp-teal\) !important;/, 'the V is teal');
});

test('the sidebar is slim, with the groups spaced and long names kept on one line', () => {
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    assert.match(css, /#app-container \.sidebar \{ width: 224px; \}/, 'slimmer than the 248px it was, and wide enough for "Client Coverage"');
    assert.match(css, /#app-container \.sidebar__nav \{ display: flex; flex-direction: column; gap: 0\.5rem; \}/);
    assert.match(css, /#app-container \.sub-nav-item \{ padding-left: 1\.5rem; font-size: 0\.84rem; \}/);
    assert.match(css, /white-space: nowrap; overflow: hidden; text-overflow: ellipsis;/);
});

test('the dashboard status strap is light and still: the state, its sentence and the time, with a dot whose colour and pulse carry the severity', () => {
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    const strip = page.slice(page.indexOf('{/* the state of the week'), page.indexOf('{/* first visit only'));
    assert.match(strip, /flex items-center gap-3 overflow-hidden rounded-xl border/, 'one row, not a card');
    assert.match(strip, /border-slate-200 bg-white/, 'light');
    assert.match(strip, /app-dark:bg-slate-950/, 'and still dark in the dark theme');
    assert.ok(!comp.includes('dash-ticker') && !comp.includes('TickerItem') && !comp.includes('p.ticker'), 'nothing slides on the dashboard');
    assert.ok(!css.includes('dash-ticker'), 'and its CSS is gone');
    assert.match(strip, /<p role="status" className="m-0 min-w-0 flex-1 truncate text-sm text-slate-800 app-dark:text-white"/, 'the sentence is plain, readable text');
    assert.match(css, /data-theme="light"\] #app-container \.dash-strap p \{ color: #1e293b; \}/, 'dark ink on the light strap, against the older stylesheet');
    assert.match(css, /data-theme="dark"\] #app-container \.dash-strap p \{ color: #ffffff; \}/, 'white on the dark one');
    assert.match(comp, /watch: \{ accent: 'bg-red-600 text-red-600[^}]*dash-pulse--urgent' \}/, 'red, hardest beat, when something needs looking at');
    assert.match(comp, /collecting: \{ accent: 'bg-amber-500[^}]*dash-pulse--soon' \}/, 'amber and quicker while there is too little to judge');
    assert.match(comp, /stable: \{ accent: 'bg-slate-500[^}]*dash-pulse--calm' \}/);
    assert.match(comp, /good: \{ accent: 'bg-teal-600[^}]*dash-pulse--calm' \}/);
    assert.match(strip, /size-2\.5 rounded-full \$\{st\.accent\} \$\{st\.pulse\}/, 'the dot wears the severity and the pulse');
    assert.match(css, /\.dash-pulse--urgent \{ animation-duration: 1\.1s; --ring: 10px; \}/, 'the ring is widest and fastest for the urgent state');
    assert.match(css, /\.dash-pulse--soon \{ animation-duration: 2\.2s; --ring: 8px; \}/);
    assert.match(css, /box-shadow: 0 0 0 0 color-mix\(in srgb, currentColor 55%, transparent\)/, 'the ring is the dot\'s own colour');
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.dash-pulse \{ animation: none; \} \}/);
    assert.match(strip, /title="A rule over the stored coverage, not an AI opinion/, 'the caveat is kept, out of the way');
});

test('headlines carry the clock time as well as how long ago, with the full stamp on hover', () => {
    assert.match(app, /const clockOf = \(unixSeconds: number\) =>/);
    assert.match(app, /timeZone: 'Asia\/Kuala_Lumpur'/);
    assert.match(app, /<time datetime="\$\{new Date\(i\.publishedAt \* 1000\)\.toISOString\(\)\}" title="\$\{escapeHtml\(stampOf\(i\.publishedAt\)\)\}">\$\{timeAgo\(i\.publishedAt\)\} · \$\{escapeHtml\(clockOf\(i\.publishedAt\)\)\}<\/time>/);
});

test('the Barcelona Principles section is the loud one on the landing page, and beats the panel default', () => {
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    // an earlier rule paints every landing panel; these carry `body` so they win on specificity rather than on !important alone
    assert.match(css, /html\[data-theme\] body #landing-page #measurement \{[^}]*linear-gradient\(160deg, #0f172a/);
    assert.match(css, /#measurement \.features-headline \{[^}]*clamp\(2\.4rem, 5vw, 3\.9rem\)/);
    assert.match(css, /#measurement \.pr--ave \{ grid-column: 1 \/ -1; order: 9;/, 'the AVE promise spans the row');
});

test('the persistent "Get started" card is gone; only the first-run walkthrough, which opens once, stays', () => {
    assert.ok(!comp.includes('startHtml'), 'no card on the page');
    assert.ok(!app.includes('dash-start-dismiss') && !app.includes('data-start-pull'), 'and none of its wiring');
    assert.match(page, /<GetStarted steps=\{p\.startSteps\}/, 'the walkthrough is kept');
    assert.ok(page.indexOf('<GetStarted') < page.indexOf('const blocks'), 'outside the sections a person can move');
});

test('Social buzz sits in the closing row, and only checks when asked because each check costs a credit', () => {
    const i = page.indexOf('Social buzz');
    assert.ok(i > page.indexOf('id="dash-voices-body"') && i < page.indexOf('id="dash-sov-body"'), 'after the outlets and voices, before share of voice');
    assert.match(page, /id="dash-social-body"/);
    assert.match(page, /id="dash-social-go"/, 'a button, not a call on load');
    assert.match(page, /Each check uses one credit and is reused for 30 minutes/);
    assert.match(page, /Worldwide data, so check it is really about this client\./, 'says what the figures are not');
    assert.ok(!page.includes('dash-changes-body'), 'the "What changed" panel gave this place to social buzz');
});

test('the "What changed" rules are gone, file and wiring alike', () => {
    assert.ok(!fs.existsSync(new URL('../dashboard-changes.ts', import.meta.url)), 'the module was deleted, not left unused');
    assert.ok(!app.includes('dashboard-changes'), 'and nothing refers to it');
});

test('every KPI tile opens the coverage behind its number, filtered the way the tile says', () => {
    // the four targets, in the order the tiles are built
    assert.match(app, /evidence: \{ label: 'See the tagged coverage' \}/);
    assert.match(app, /evidence: \{ label: 'See the newest coverage' \}/);
    assert.match(app, /evidence: \{ label: 'See the negative coverage', sentiment: 'Negative' \}/);
    assert.match(app, /evidence: namedSectors\[0\] \? \{ label: `See \$\{namedSectors\[0\]\.name\} coverage`, sector: namedSectors\[0\]\.name \} : undefined/);
    // the evidence must match the figure: the dashboard counts national news, so no client home state and no other filter is left behind
    const open = app.slice(app.indexOf('const openEvidence ='), app.indexOf("switchView('signal-feed-view');", app.indexOf('const openEvidence =')));
    assert.match(open, /feedChannel = 'news';/);
    assert.match(open, /feedFilters\.audience = ''; feedFilters\.risk = '';/);
    assert.match(open, /feedFilters\.state = ''; feedStateTouched = true;/);
    assert.match(app, /onEvidence: openEvidence,/);
});

test('a tile is reachable by keyboard and says where it goes; a headline inside one does not trigger it', () => {
    assert.match(comp, /role: 'button', tabIndex: 0, 'data-evidence': ev\.label, 'aria-label': `\$\{label\}\. \$\{ev\.label\}`/);
    assert.match(comp, /if \(e\.key === 'Enter' \|\| e\.key === ' '\) \{ e\.preventDefault\(\); go\(e\); \}/);
    assert.match(comp, /if \(!\(e\.target as HTMLElement\)\?\.closest\('\[data-goto\]'\)\) open\(ev\)/, 'Needs attention and the mix are their own things');
    assert.match(comp, /<LeadTile lead=\{p\.lead\} onEvidence=\{onEvidence\} actions=\{mine\('net'\)\} onAction=\{p\.onAction\} \/>/);
    // each part of the sentiment mix opens its own coverage
    assert.match(comp, /onEvidence\(\{ label: `See the \$\{m\.label\.toLowerCase\(\)\} coverage`, sentiment: m\.label \}\)/);
});
