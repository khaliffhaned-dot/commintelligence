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

test('reads top to bottom: status, what needs you, the four KPIs, social buzz, the map with keywords, the two charts, share of voice and outlets, then the headlines', () => {
    const order = ['role="status"', '<GetStarted', '<ActionQueue', 'data-kpi-row', 'id="dash-social-body"', 'id="dash-region-map"', 'id="dash-topics-body"',
        'id="dash-trend-chart"', 'id="dash-sector-chart"', 'id="dash-sov-body"', 'id="dash-ai-summary"', 'id="dash-outlet-chart"',
        'className="dash-headlines', 'id="dash-voices-body"', 'title="Coverage & trust"'];
    const pos = order.map(at);
    pos.forEach((p, i) => i && assert.ok(p > pos[i - 1], `${order[i]} comes after ${order[i - 1]}`));
    assert.ok(!page.includes('id="rag-query"'), 'document questions moved off the briefing: Ask PRVAiL is its own view');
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

test('the map takes the full width under the KPI cards, with the chosen region beside it', () => {
    const i = page.indexOf('title="Where the coverage is"');
    const card = page.slice(page.lastIndexOf('<Card', i), page.indexOf('</Card>', i));
    assert.ok(!/col-span|grid-cols-3/.test(card.slice(0, card.indexOf('title='))), 'a card of its own, not part of a split row');
    assert.match(card, /lg:grid-cols-\[minmax\(0,1fr\)_22rem\]/, 'keywords of the day beside the map');
});

test('exactly four KPI tiles: net sentiment, articles in 24 hours, negative share, top named sector', () => {
    assert.match(comp, /<LeadTile lead=\{p\.lead\} onEvidence=\{onEvidence\} \/>/);
    assert.match(comp, /\(\['articles', 'negative', 'sector'\] as const\)/, 'three more tiles, so four');
    const i = app.indexOf('const briefing: BriefingProps');
    const kpis = app.slice(app.indexOf('kpis: [', i), app.indexOf('watchHtml, otherCount,', i));
    assert.ok(kpis.length > 100 && kpis.length < 3000, 'the KPI list, and nothing after it');
    assert.equal((kpis.match(/\{ label: '[^']+', value: /g) || []).length, 3, 'three tiles beside the lead one');
    for (const t of ['Articles in the last 24 hours', 'Negative share', 'Top sector']) assert.ok(kpis.includes(`label: '${t}'`), t);
    assert.ok(!kpis.includes('Objectives met'));
    assert.match(kpis, /value: namedSectors\[0\] \? namedSectors\[0\]\.name/, 'the tile skips general news tagged Other');
    // the four numbers are one row at every width: the row never wraps, and each tile adapts to ITS OWN width (container queries)
    assert.match(page, /grid grid-cols-4 gap-\[clamp\(0\.4rem,1\.2vw,1rem\)\]/, 'four columns, always');
    assert.ok(!/<div className="grid [^"]*sm:grid-cols-2 xl:grid-cols-4" data-kpi-row/.test(page), 'no breakpoint that stacks the tiles');
    assert.equal((comp.match(/kpi--alive @container/g) || []).length, 2, 'both kinds of tile are containers');
    assert.match(comp, /\[font-size:clamp\(1\.15rem,13cqi,2rem\)\]/, 'the figure scales with the tile');
    assert.match(comp, /@max-\[13rem\]:hidden/, 'the sparkline goes first');
    assert.match(comp, /@max-\[9\.5rem\]:hidden/, 'then the sentence under the figure');
});

test('one title per idea: no card repeats another card’s name', () => {
    const titles = [...page.matchAll(/title="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(titles.length >= 5);
    assert.equal(new Set(titles).size, titles.length, `repeated card titles: ${titles.join(', ')}`);
    assert.match(page, /AI summary of the week/, 'the AI card says it is the AI one');
    assert.equal((page.match(/This week at a glance/g) || []).length, 0, 'the rules card gave its place to share of voice');
});

test('no dual-axis chart, and each chart answers one question: tone by day as stacked columns, sector tone as diverging bars, outlets as one-hue bars', () => {
    const fn = app.slice(app.indexOf("make('dashTrend'"), app.indexOf('// RAG query'));
    assert.ok(fn.length > 100);
    assert.ok(!/opposite: true/.test(fn), 'no second y-axis');
    assert.match(fn, /type: 'bar', height: 280, stacked: true/, 'columns split by tone, so the shift shows in the colours');
    assert.ok(!app.includes("make('dashNet'"), 'the net-sentiment line was folded into the columns');
    assert.match(app, /colors: \{ ranges: \[\{ from: -100, to: -1, color: PAL\.neg \}, \{ from: 0, to: 0, color: PAL\.neu \}, \{ from: 1, to: 100, color: PAL\.pos \}\] \}/, 'sector bars are vermilion left of zero, teal right');
    assert.match(app, /r\.total >= MIN_SECTOR_SAMPLE/, 'a sector with too few articles has no bar');
    assert.match(app, /categories: sectorNet\.map\(\(r\) => `\$\{r\.name\} \(\$\{r\.total\}\)`\)/, 'the count is in the label');
    assert.match(app, /make\('dashOutlets', '#dash-outlet-chart'/);
});

test('sentiment colours are the validated diverging pair (teal, grey, vermilion), on the charts, the lead tile and the map', () => {
    assert.match(app, /pos: isDark \? '#0f9f92' : '#0d9488', neu: isDark \? '#64748b' : '#a3acb9', neg: isDark \? '#e8603a' : '#e4572e'/);
    assert.match(comp, /pos: 'bg-\[#0d9488\] app-dark:bg-\[#0f9f92\]', neu: 'bg-\[#a3acb9\] app-dark:bg-\[#64748b\]', neg: 'bg-\[#e4572e\] app-dark:bg-\[#e8603a\]'/);
    assert.match(app, /return net > 5 \? \(dark \? '#0f9f92' : '#0d9488'\) : net < -5 \? \(dark \? '#e8603a' : '#e4572e'\)/);
    assert.match(page, /Not shown either: \$\{p\.otherCount\} general-news article/);
});

test('every element the chart, map and button code looks up is still on the page', () => {
    for (const id of ['dash-export-pdf', 'dash-pull-button', 'dash-live-alerts', 'dash-trend-chart', 'dash-outlet-chart', 'dash-ai-summary', 'dash-sector-chart', 'dash-region-map',
        'dash-topics-body', 'dash-voices-body', 'dash-hide-other', 'dash-social-body', 'dash-social-go', 'dash-sov-body', 'dash-export-content'])
        assert.ok(comp.includes(`id="${id}"`), id);
    for (const cls of ['dash-attention', 'dash-headlines', 'dash-list', 'kpi--alive']) assert.ok(comp.includes(cls), cls);
});

test('the map is two satellite panes, so the two halves of the country sit together instead of either side of the sea', () => {
    const map = app.slice(app.indexOf('const mapPanes'), app.indexOf("if (appState.charts.dashMix)"));
    assert.match(map, /\['dash-region-map', \[\[0\.8, 99\.3\], \[6\.9, 104\.8\]\], \(lng\) => lng < 105\]/, 'Peninsular Malaysia');
    assert.match(map, /\['dash-region-map-east', \[\[0\.6, 109\.0\], \[7\.6, 119\.5\]\], \(lng\) => lng >= 105\]/, 'Sabah, Sarawak and Labuan');
    assert.ok(!/tile\.openstreetmap\.org/.test(map), 'no street map behind the coverage');
    assert.match(map, /World_Imagery\/MapServer\/tile/, 'satellite imagery');
    assert.match(page, /imagery: Esri/, 'credited on the card');
    assert.match(map, /fetch\('\/data\/malaysia-states\.geojson'\)/, 'the state outlines over the imagery');
    assert.match(map, /scrollWheelZoom: false/, 'the page scrolls past the map instead of zooming it');
    assert.ok(comp.includes('id="dash-region-map-east"'));
});

test('choosing a region zooms its pane to it, and closing the popup takes the pane back out', () => {
    const map = app.slice(app.indexOf('const mapPanes'), app.indexOf("if (appState.charts.dashMix)"));
    assert.match(map, /marker\.on\('click', \(\) => map\.flyTo\(\[r\.lat, r\.lng\], Math\.min\(9, map\.getZoom\(\) \+ 2\)/);
    assert.match(map, /marker\.on\('popupclose', \(\) => map\.flyToBounds\(bounds/);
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

test('the landing hero is a glass panel over a slow background, with an opaque fallback and no motion when motion is reduced', () => {
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    assert.match(css, /#landing-page \.landing-hero \{[^}]*background: rgba\(255, 255, 255, 0\.72\)/, 'readable without backdrop-filter');
    assert.match(css, /@supports \(\(-webkit-backdrop-filter: blur\(1px\)\) or \(backdrop-filter: blur\(1px\)\)\)/);
    // Thinner than the fallback on purpose: where the browser can blur, more of the moving network shows through the panel.
    assert.match(css, /rgba\(255, 255, 255, 0\.42\), rgba\(255, 255, 255, 0\.3\)/, 'the glass is barely tinted where it can blur');
    assert.match(css, /backdrop-filter: saturate\(165%\) blur\(26px\)/);
    assert.match(css, /border: 1px solid rgba\(15, 23, 42, 0\.1\)/, 'a real edge, not a floating blur');
    assert.match(css, /@keyframes hero-drift/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*html\[data-theme\] #landing-page \.hero-light::before[^}]*animation: none;/);
});

test('the landing mark is the V alone, with PRVAiL kept as its name', () => {
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.match(html, /<div class="landing-logo" aria-label="PRVAiL">/, 'screen readers still hear the full name');
    assert.match(css, /#landing-page \.landing-logo \{[^}]*font-size: 0;/);
    assert.match(css, /#landing-page \.landing-logo \.wm-v \{[^}]*font-size: 2rem/);
});

test('the sidebar is slim, with the groups spaced and long names kept on one line', () => {
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    assert.match(css, /#app-container \.sidebar \{ width: 224px; \}/, 'slimmer than the 248px it was, and wide enough for "Client Coverage"');
    assert.match(css, /#app-container \.sidebar__nav \{ display: flex; flex-direction: column; gap: 0\.5rem; \}/);
    assert.match(css, /#app-container \.sub-nav-item \{ padding-left: 1\.5rem; font-size: 0\.84rem; \}/);
    assert.match(css, /white-space: nowrap; overflow: hidden; text-overflow: ellipsis;/);
});

test('the status line is a ticker: one row that moves, coloured by how much attention the week wants', () => {
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    const strip = page.slice(page.indexOf('{/* status ticker'), page.indexOf('{/* the four headline numbers'));
    assert.match(strip, /flex items-center gap-3 overflow-hidden rounded-xl border/, 'one row, not a card');
    assert.match(strip, /bg-slate-900/, 'a dark band, like a broadcast strap');
    assert.match(strip, /<TickerItem key=/, 'each line carries its outlet');
    // the app's older stylesheet colours text inside the shell slate, which on this band would be unreadable
    assert.match(css, /#app-container \.dash-ticker__item span { color: #ffffff; }/, 'the headlines are white on the band');
    assert.match(css, /#app-container \.dash-strap time { color: #cbd5e1; }/);
    assert.match(comp, /word: 'text-slate-300!'/, "and the state's own colour holds too");
    assert.match(strip, /className="dash-ticker__track"/, 'the lines slide past');
    assert.match(strip, /\[0, 1\]\.map/, 'the lines are laid twice so the loop has no seam');
    assert.match(strip, /aria-hidden="true"/, 'the moving strip is decorative');
    assert.match(strip, /<p role="status" className="sr-only">/, 'and the same words are still text for screen readers');
    assert.match(css, /\.dash-ticker__track \{ animation: none; \}/, 'it stops for anyone who asked for less motion');
    assert.match(css, /\.dash-ticker:hover \.dash-ticker__track/, 'and pauses under the pointer');
    assert.match(comp, /watch: \{ accent: 'bg-orange-500'[^}]*dash-pulse--urgent' \}/, 'the colour follows the urgency');
    assert.match(comp, /collecting: \{[^}]*dash-pulse--soon' \}/);
    assert.match(comp, /stable: \{[^}]*dash-pulse--calm' \}/);
    assert.match(css, /\.dash-pulse--urgent \{ animation-duration: 1\.1s; \}/, 'and so does how fast the marker beats');
    assert.match(css, /\.dash-pulse--soon \{ animation-duration: 2\.2s; \}/);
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
    assert.match(css, /#measurement \.pr--ave \{ grid-column: 1 \/ -1; order: 9;/, 'the AVE promise closes the list');
});

test('the persistent "Get started" card is gone; only the first-run walkthrough, which opens once, stays', () => {
    assert.ok(!comp.includes('startHtml'), 'no card on the page');
    assert.ok(!app.includes('dash-start-dismiss') && !app.includes('data-start-pull'), 'and none of its wiring');
    assert.match(page, /<GetStarted steps=\{p\.startSteps\}/, 'the walkthrough is kept');
    assert.ok(page.indexOf('<GetStarted') < page.indexOf('<ActionQueue'), 'outside the sections a person can move');
});

test('Social buzz sits under the numbers, and only checks when asked because each check costs a credit', () => {
    const i = page.indexOf('Social buzz');
    assert.ok(i > page.indexOf('data-kpi-row') && i < page.indexOf('id="dash-region-map"'), 'under the numbers, above the map');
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
    assert.match(comp, /<LeadTile lead=\{p\.lead\} onEvidence=\{onEvidence\} \/>/);
    // each part of the sentiment mix opens its own coverage
    assert.match(comp, /onEvidence\(\{ label: `See the \$\{m\.label\.toLowerCase\(\)\} coverage`, sentiment: m\.label \}\)/);
});

test('the landing hero runs the network background behind its glass, drawn hard enough to see on a light page', () => {
    assert.match(app, /const hero = document\.querySelector\('#landing-page \.hero-light'\)/);
    assert.match(app, /initLandingBackground\(canvas, hero, strength\(\)\)/);
    assert.match(app, /data-theme'\) === 'dark' \? 1\.6 : 4\.5/, 'a light page needs the alphas raised');
    const bg = fs.readFileSync(new URL('../landing-bg.ts', import.meta.url), 'utf8');
    assert.match(bg, /export function initLandingBackground\(canvas: HTMLCanvasElement, host: HTMLElement, gain = 1\)/);
    assert.match(bg, /const alpha = \(v: number\) => Math\.min\(1, v \* gain\)\.toFixed\(3\);/);
    assert.ok(!/rgba\(\$\{TEAL\}, 0\.\d+\)/.test(bg), 'every alpha goes through the gain');
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    assert.match(css, /#landing-page \.hero-bg \{ position: absolute; inset: 0; z-index: -1;/, 'behind the glass, not over it');
});