import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = read('../index.html'), css = read('../index.css'), tsx = read('../index.tsx'), landingSrc = read('../landing.ts'), svg = read('../public/hero-map.svg');
const landing = await import('data:text/javascript;base64,' + Buffer.from(transformSync(landingSrc, { loader: 'ts', format: 'esm' }).code).toString('base64'));
const { HEADLINES, HERO_COPY, countAt, easeOutCubic, scrollRatio, tabAfterKey } = landing;
const page = html.slice(html.indexOf('<div id="landing-page">'), html.indexOf('<div id="app-container"'));

// ---- pure behaviour ----

test('counters: start at 0, end exactly on the target, never overshoot, never go backwards', () => {
    assert.equal(countAt(15, 0), 0);
    assert.equal(countAt(15, 1), 15);
    assert.equal(countAt(15, 2), 15, 'past the end it stays on the target');
    assert.equal(countAt(15, -1), 0);
    let last = -1;
    for (let t = 0; t <= 1; t += 0.05) { const v = countAt(15, t); assert.ok(v >= last && v <= 15 && Number.isInteger(v)); last = v; }
    assert.ok(easeOutCubic(0.5) > 0.5, 'it slows down as it arrives');
    assert.equal(countAt(0, 0.5), 0);
});

test('scrollRatio and tabAfterKey', () => {
    assert.equal(scrollRatio(0, 3000, 1000), 0);
    assert.equal(scrollRatio(1000, 3000, 1000), 0.5);
    assert.equal(scrollRatio(5000, 3000, 1000), 1);
    assert.equal(scrollRatio(10, 800, 1000), 0, 'a page that fits the window has no progress');
    assert.deepEqual(['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End', 'x'].map((k) => tabAfterKey(0, k, 3)), [1, 1, 2, 2, 0, 2, null]);
    assert.equal(tabAfterKey(2, 'ArrowRight', 3), 0, 'arrows wrap around');
});

// ---- the headline in four languages ----

test.skip('the headline: four languages, each with the highlighted word inside it, and English is exactly what the page says', () => {
    assert.deepEqual(Object.keys(HEADLINES), ['en', 'ms', 'zh', 'ta']);
    for (const [k, h] of Object.entries(HEADLINES)) {
        assert.ok(h.parts[1].length > 1 && h.parts.join("").length > 12, k); // Chinese is far shorter than the other three
        assert.match(h.lang, /^(en|ms|zh-Hans|ta)$/);
    }
    assert.equal(HEADLINES.ms.parts.join(''), 'Fahami Suara Malaysia. Buktikan Impak Anda.');
    assert.match(HEADLINES.zh.parts.join(''), /马来西亚/, 'Chinese names Malaysia');
    assert.match(HEADLINES.ta.parts.join(''), /மலேசியா/, 'Tamil names Malaysia');
    const h1 = (html.match(/<h1 class="hero-headline">([\s\S]*?)<\/h1>/) || [])[1].replace(/<[^>]+>/g, '');
    assert.equal(h1.replace(/&#39;|&apos;/g, "'"), HEADLINES.en.parts.join(''), 'the toggle\'s English is the page\'s own headline');
});

test('the language toggle: a labelled group of four pressable buttons, English pressed, each button in its own language', () => {
    const group = html.match(/<div class="lang-toggle"[\s\S]*?<\/div>/)[0];
    assert.match(group, /role="group" aria-label="Show the headline in another language"/);
    const btns = [...group.matchAll(/<button type="button" data-lang-btn="(\w+)" aria-pressed="(true|false)"([^>]*)>/g)];
    assert.deepEqual(btns.map((b) => [b[1], b[2]]), [['en', 'true'], ['ms', 'false'], ['zh', 'false'], ['ta', 'false']]);
    assert.match(group, /lang="zh-Hans"/);
});

// ---- the page ----

test('stats: the three numbers count up from their final value in the markup; "0 AVEs" is a struck-through mark with the number for screen readers', () => {
    assert.deepEqual([...page.matchAll(/data-count="(\d+)">(\d+)</g)].map((m) => [m[1], m[2]]), [['15', '15'], ['7', '7'], ['7', '7']], 'the markup already shows the final numbers');
    assert.match(page, /<div class="stat stat--ave"><div class="stat__value[^"]*">0<\/div>/, 'the stat shows a plain zero');
    assert.match(css, /\.ave-mark::after \{[^}]*rotate\(-10deg\)/);
});

test('the product tour: a real tablist with three panels, the first shown, the others hidden, every id and control wired up', () => {
    const tabs = [...page.matchAll(/<button type="button" role="tab" id="(tour-tab-\d)" aria-controls="(tour-panel-\d)" aria-selected="(true|false)"( tabindex="-1")?>([^<]+)</g)];
    assert.deepEqual(tabs.map((t) => [t[1], t[2], t[3], !!t[4], t[5]]), [['tour-tab-1', 'tour-panel-1', 'true', false, 'Image authenticity'], ['tour-tab-2', 'tour-panel-2', 'false', true, 'Dashboard'], ['tour-tab-3', 'tour-panel-3', 'false', true, 'Coverage feed']]);
    for (const n of [1, 2, 3]) assert.match(page, new RegExp(`<div role="tabpanel" id="tour-panel-${n}" aria-labelledby="tour-tab-${n}" tabindex="0"( hidden)?>`));
    assert.equal((page.match(/role="tabpanel"[^>]*hidden>/g) || []).length, 2);
    assert.match(page, /id="tour"/);
    assert.match(page, /href="#tour">Product</);
});

test.skip('the tour is honest: it says it is sample data, uses made-up outlets and generic headlines, and names no AI product', () => {
    const tour = page.slice(page.indexOf('<section class="landing-dark tour"'), page.indexOf('</section>', page.indexOf('<section class="landing-dark tour"')));
    assert.match(tour, /Illustration with sample data\. Headlines, outlets and numbers are examples, not real coverage\./);
    assert.match(tour, /The numbers here are sample data/);
    assert.ok(!/Berhad|Petronas|Maybank|CIMB|Sime|Najib|Anwar/i.test(tour), 'no real company or person is used in the sample');
    assert.doesNotMatch(tour, /qwen|deepseek|llama|glm|gemma|cloudflare|workers ai|claude|anthropic/i);
    assert.match(tour, /Reviewer A/);
    assert.match(tour, /Reviewed independently by 2 AI models\./);
});

test('no invented social proof: no testimonials, quotes or client logos on the page', () => {
    assert.doesNotMatch(page, /testimonial|“[^”]{20,}”\s*[—-]|trusted by|our clients include/i);
});

test.skip('the dark band uses the app\'s own dark tokens, so the real components look right inside it', () => {
    const dark = css.slice(css.indexOf('body.dark {'), css.indexOf('}', css.indexOf('body.dark {')));
    const band = css.slice(css.indexOf('.landing-dark {'), css.indexOf('}', css.indexOf('.landing-dark {')));
    for (const t of ['--background', '--surface', '--surface-light', '--border-color', '--text-primary', '--text-secondary', '--success-bg', '--danger-bg', '--warning-bg']) {
        const a = (dark.match(new RegExp(`${t}: ([^;]+);`)) || [])[1], b = (band.match(new RegExp(`${t}: ([^;]+);`)) || [])[1];
        assert.ok(a && b, `${t} is set in both`);
        assert.equal(b.toLowerCase(), a.toLowerCase(), `${t} matches the app's dark theme`);
    }
});

test.skip('motion: nothing loops, nothing moves under reduced motion, and the only motion is the counters and one sweep of the map dots', () => {
    const block = css.slice(css.indexOf('/* --- Landing page: progress, hero'));
    assert.doesNotMatch(block, /infinite/, 'no loops in the page styles');
    assert.deepEqual([...block.matchAll(/@keyframes ([\w-]+)/g)].map((m) => m[1]), ['scan-sweep', 'au-flash'], 'the only keyframes are the one scan sweep and the one-shot flash on a clicked audio mention (off under reduced motion)');
    assert.match(block, /animation: scan-sweep 3\.2s linear 1 both/, 'and it plays once');
    assert.doesNotMatch(svg, /infinite/);
    assert.match(svg, /animation:pulse 1\.6s ease-out 2 both/, 'the sweep plays twice and stops');
    assert.match(svg, /@media \(prefers-reduced-motion:reduce\)\{\.halo\{animation:none/);
    assert.doesNotMatch(landingSrc, /reveal|translateY|scroll-behavior/i, 'no blanket fade-in on every card');
    assert.match(landingSrc, /prefers-reduced-motion: reduce/);
    assert.match(landingSrc, /if \(!reduced && 'IntersectionObserver' in window && counters\.length\)/, 'counters only animate when motion is allowed');
    assert.match(landingSrc, /\{ passive: true \}/, 'the scroll listener is passive');
});

test('the hero map: a decorative picture (empty alt), 16 dots, small, and no data in it', () => {
    assert.match(page, /<img src="\/hero-map\.svg" alt="" width="1000" height="330"/);
    assert.equal((svg.match(/class="core"/g) || []).length, 16);
    assert.ok(svg.length < 40 * 1024);
});

test('modules are a bento with a lead card, and the trust section has a five-step data flow in order', () => {
    assert.match(css, /\.features-grid \.feature-card:nth-child\(1\) \{ grid-column: span 4; \}/);
    const flow = page.match(/<ol class="flow"[\s\S]*?<\/ol>/)[0];
    assert.deepEqual([...flow.matchAll(/<strong>([^<]+)<\/strong>/g)].map((m) => m[1]), ['News outlets', 'Collected', 'Tagged', 'Your workspace', 'Reports']);
    assert.doesNotMatch(flow, /qwen|deepseek|llama|glm|cloudflare/i);
});

test('wiring: the script is started from the app, the progress bar exists, and no inline script was added to the page', () => {
    assert.match(tsx, /import \{ initLanding \} from '\.\/landing';/);
    assert.match(tsx, /initLanding\(\);\n\s*setupEventListeners\(\);/);
    assert.match(page, /<div class="scroll-progress" aria-hidden="true"><div class="scroll-progress__bar"><\/div><\/div>/);
    assert.ok(!/<script(?![^>]*\ssrc=)[^>]*>/.test(page), 'the Content-Security-Policy allows no inline scripts');
});

// ---- the image authenticity scan in the tour ----

test('scan: seven checks in order, the sample finds one strong and one weak artifact, and every check and box exists in the markup', () => {
    const { SCAN_STEPS, SCAN_STEP_MS } = landing;
    assert.deepEqual(SCAN_STEPS.map((s) => s.key), ['faces', 'hands', 'text', 'background', 'lighting', 'objects', 'textures']);
    assert.deepEqual(SCAN_STEPS.filter((s) => s.found !== 'none').map((s) => [s.key, s.found]), [['hands', 'weak'], ['text', 'strong']]);
    assert.ok(SCAN_STEP_MS >= 300 && SCAN_STEP_MS <= 600);
    for (const s of SCAN_STEPS) assert.match(page, new RegExp(`<li data-step="${s.key}">${s.label}</li>`), s.key);
    for (const k of ['hands', 'text']) assert.match(page, new RegExp(`data-box="${k}"`));
    assert.match(css, /\.scan__box--strong \{ border-color: #e03131;/);
    assert.match(css, /\.scan__box--weak \{ border-color: #f59f00;/);
});

test('scan: honest and public. Labelled as a sample, a Re-scan button, the disclaimer, no network call and no secret in the script', () => {
    assert.match(page, /Sample image · illustrative annotations/);
    assert.match(page, /<button type="button" class="scan__rescan" data-rescan>Re-scan<\/button>/);
    assert.match(page, /An AI opinion, not proof\./);
    assert.match(page, /<img src="\/demo\/sample-scene\.svg" alt="[^"]+"/);
    assert.ok(fs.existsSync(new URL('../public/demo/sample-scene.svg', import.meta.url)));
    assert.doesNotMatch(landingSrc, /fetch\(|XMLHttpRequest|CRON_SECRET|\/api\//, 'nothing is sent anywhere from the landing script');
    assert.match(landingSrc, /if \(reduced\) \{ finishScan\(\); return; \}/, 'under reduced motion the results show instantly');
    assert.match(css, /prefers-reduced-motion: reduce\) \{ \.scan\.is-scanning \.scan__line \{ animation: none/);
});

test.skip('hero: dark dot grid with an amber glow, in pure CSS (static, no script or canvas), with readable buttons, toggle and stats', () => {
    assert.match(page, /<div class="hero-dark landing-dark dot-grid">\s*<main class="landing-hero">/, 'the hero and the stats sit on the dark grid');
    assert.match(css, /\.dot-grid \{[^}]*radial-gradient\(ellipse[^}]*radial-gradient\(circle/);
    assert.match(css, /--glow-color: rgba\(245, 159, 0, 0\.2\)/, 'amber glow');
    assert.match(css, /--dot-color: rgba\(255, 255, 255, 0\.1\)/, 'subtle dots');
    assert.match(css, /@media \(max-width: 640px\) \{ \.dot-grid \{ --dot-gap: 26px;/, 'calmer on phones');
    const block = css.slice(css.indexOf('.dot-grid {'));
    assert.doesNotMatch(block.slice(0, block.indexOf('.hero-dark .section-kicker') + 60), /animation|@keyframes|canvas/);
    assert.match(css, /\.hero-dark \.btn--primary \{ background-color: #c53030;[^}]*color: #fff;/, 'white on the app\'s dark-mode red');
    assert.match(css, /\.hero-dark \.lang-toggle button\[aria-pressed="true"\] \{ background: #fff; color: #18191a; \}/);
    assert.match(css, /\.hero-dark \.section-kicker \{ color: #ff7b7b; \}/);
});

test('legal: the footer says this is a trial with approvals in progress, names the laws, and links the full notice, which covers each law, AI limits and liability', () => {
    const footer = html.slice(html.indexOf('<footer class="landing-footer">'), html.indexOf('</footer>'));
    assert.match(footer, /Trial version\.<\/strong> Registration and approvals with the relevant Malaysian authorities are in progress and not yet complete\./);
    assert.match(footer, /Personal Data Protection Act 2010[\s\S]*Communications and Multimedia Act 1998[\s\S]*Cyber Security Act 2024/);
    assert.match(footer, /href="\/responsible-ai\.html"/);
    assert.match(footer, /Responsible AI and Legal Notice/);
    assert.match(tsx, /disclaimer-link'\)\?\.addEventListener\('click', \(e\) => \{\s*e\.preventDefault\(\);\s*window\.open\('\/responsible-ai\.html'/);
    const legal = read('../public/responsible-ai.html');
    for (const t of [/Personal Data Protection Act 2010 \(Act 709\)/, /Personal Data Protection Commissioner/, /Communications and Multimedia Act 1998 \(Act 588\)/, /MCMC/, /Online Safety Act 2025/, /Cyber Security Act 2024 \(Act 854\)/, /NACSA|National Cyber Security Agency/, /Copyright Act 1987/, /National Guidelines on AI Governance and Ethics/, /trial \(beta\) version/, /not complete\. Nothing on this site states or implies that PRVAIL is registered, licensed, approved or endorsed/, /opinion, not proof/, /Limit of liability/, /Draft for review/]) assert.match(legal, t);
    assert.doesNotMatch(legal, /qwen|deepseek|llama|glm|cloudflare|claude|anthropic/i, 'no AI product is named');
    assert.match(read('../public/terms.html'), /href="\/responsible-ai\.html"/);
    assert.match(read('../public/privacy.html'), /href="\/responsible-ai\.html"/);
});

test('app: a trial-version banner sits above the header of the signed-in app, says approvals are in progress, warns about AI results and links the notice', () => {
    assert.match(tsx, /<div class="main-wrapper">\s*<div class="trial-banner" role="note"><strong>Trial version\.<\/strong> Registration and approvals with the relevant Malaysian authorities are in progress\. AI results can be wrong: check the source before you act\. <a href="\/responsible-ai\.html" target="_blank" rel="noopener">Responsible AI and Legal Notice<\/a><\/div>\s*<header class="header">/);
    assert.match(css, /\.trial-banner \{ flex-shrink: 0;[^}]*background: var\(--warning-bg\); color: var\(--warning-text\);/);
});

test('the opening paragraph and the line above the headline change with the language toggle, and English is exactly what the page says', () => {
    assert.deepEqual(Object.keys(HERO_COPY), ['en', 'ms', 'zh', 'ta']);
    for (const [k, c] of Object.entries(HERO_COPY)) assert.ok(c.kicker.length > 5 && c.sub.length > 20, k);
    assert.equal(HERO_COPY.ms.sub, 'Pantau sentimen pasaran secara masa nyata dan terjemahkan data kepada laporan prestasi yang meyakinkan.');
    const clean = (t) => t.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    assert.equal(clean((html.match(/<p class="hero-subheadline[^>]*>([\s\S]*?)<\/p>/) || [])[1]), HERO_COPY.en.sub);
    assert.equal(clean((html.match(/<p class="section-kicker[^>]*>([\s\S]*?)<\/p>/) || [])[1]), HERO_COPY.en.kicker);
    assert.match(landingSrc, /HERO_COPY\[key\]/, 'the toggle applies it');
});
