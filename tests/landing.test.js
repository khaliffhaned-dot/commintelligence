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
    assert.ok(page.includes('class="img-slot img-slot--hero"'), 'the hero image is an empty slot for the owner to fill');
    assert.equal((svg.match(/class="core"/g) || []).length, 16);
    assert.ok(svg.length < 40 * 1024);
});


test('wiring: the script is started from the app, the progress bar exists, and no inline script was added to the page', () => {
    assert.match(tsx, /import \{ initLanding \} from '\.\/landing';/);
    assert.match(tsx, /initLanding\(\);\s*initNewsTicker\(document\.getElementById\('landing-page'\) \|\| document\);\s*initOutletMarks\(\);\s*initModulesSelector\(document\.getElementById\('landing-page'\) \|\| document\);\s*(?:const ctaBand = [^\n]*initCtaParticles\(ctaBand\);\s*)?setupEventListeners\(\);/, 'the news strip and the outlet logos start right after the landing page exists');
    assert.match(page, /<div class="scroll-progress" aria-hidden="true"><div class="scroll-progress__bar"><\/div><\/div>/);
    assert.ok(!/<script(?![^>]*\ssrc=)[^>]*>/.test(page), 'the Content-Security-Policy allows no inline scripts');
});

// ---- the image authenticity scan in the tour ----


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

test('legal: the footer warns about AI results, names the laws, and links the full notice, which covers each law, AI limits and liability', () => {
    const footer = html.slice(html.indexOf('<footer class="landing-footer">'), html.indexOf('</footer>'));
    assert.match(footer, /AI results can be wrong and are not legal, financial or forensic advice\./);
    assert.doesNotMatch(html, /Trial version|approvals with the relevant Malaysian authorities are in progress/, 'no trial or pending-approval wording');
    assert.match(footer, /Personal Data Protection Act 2010[\s\S]*Communications and Multimedia Act 1998[\s\S]*Cyber Security Act 2024/, 'the three laws are named in the footer');
    assert.match(footer, /href="\/responsible-ai\.html"/);
    assert.match(footer, /Responsible AI and Legal Notice/);
    assert.match(tsx, /disclaimer-link'\)\?\.addEventListener\('click', \(e\) => \{\s*e\.preventDefault\(\);\s*window\.open\('\/responsible-ai\.html'/);
    const legal = read('../public/responsible-ai.html');
    for (const t of [/Personal Data Protection Act 2010 \(Act 709\)/, /Personal Data Protection Commissioner/, /Communications and Multimedia Act 1998 \(Act 588\)/, /MCMC/, /Online Safety Act 2025/, /Cyber Security Act 2024 \(Act 854\)/, /NACSA|National Cyber Security Agency/, /Copyright Act 1987/, /National Guidelines on AI Governance and Ethics/, /Nothing on this site states or implies that PRVAIL is licensed, approved or endorsed/, /No deepfake detection/, /a lead, not proof/, /Limit of liability/]) assert.match(legal, t);
    assert.doesNotMatch(legal, /qwen|deepseek|llama|glm|cloudflare|claude|anthropic/i, 'no AI product is named');
    for (const page of ['responsible-ai', 'terms', 'privacy']) {
        const text = read(`../public/${page}.html`);
        assert.doesNotMatch(text, /Draft for review|\[[a-z][^\]]{2,}\]|trial version|approvals with the relevant Malaysian authorities are in progress/i, `${page}: final text, no placeholders or trial wording`);
        assert.match(text, /Last updated: \d{1,2} [A-Z][a-z]+ \d{4}/, `${page}: dated`);
        assert.match(text, /MetiKulos/, `${page}: names the operator`);
        assert.match(text, /mailto:hello@prvail\.my/, `${page}: a contact address that is delivered`);
    }
    assert.match(read('../public/terms.html'), /href="\/responsible-ai\.html"/);
    assert.match(read('../public/privacy.html'), /href="\/responsible-ai\.html"/);
});

test('app: no trial banner above the signed-in app; the AI disclaimer and legal notice stay reachable', () => {
    assert.doesNotMatch(tsx, /<div class="trial-banner"/);
    assert.match(tsx, /<div class="main-wrapper">\s*<header class="header">/);
    assert.match(tsx, /disclaimer-link/);
});

test('the opening paragraph changes with the language toggle, and English is exactly what the page says', () => {
    assert.deepEqual(Object.keys(HERO_COPY), ['en', 'ms', 'zh', 'ta']);
    for (const [k, c] of Object.entries(HERO_COPY)) assert.ok(c.sub.length > 20, k);
    assert.equal(HERO_COPY.ms.sub, 'Berita Malaysia dalam empat bahasa, dikumpul setiap lima minit, serta perbualan yang melibatkan klien anda: WhatsApp, Halaman Facebook, Threads dan Telegram mereka. Setiap sebutan dipetik bersama sumbernya, setiap cerita perkauman, agama dan diraja ditanda, dan setiap laporan serta draf ditulis dengan bukti di sebaliknya — bukan metrik kotak hitam.');
    const clean = (t) => t.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    assert.equal(clean((html.match(/<p class="hero-subheadline[^>]*>([\s\S]*?)<\/p>/) || [])[1]), HERO_COPY.en.sub);
    assert.doesNotMatch(html, /hero-kicker/, 'the small caption above the headline is gone');
    assert.match(landingSrc, /HERO_COPY\[key\]/, 'the toggle applies it');
});

test('the English headline in the toggle is exactly the page headline, and the toggle keeps the signature style on a Latin word', () => {
    const clean = (t) => t.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const [before, word, after] = HEADLINES.en.parts;
    assert.equal((before + word + after).replace(/\u00a0/g, ' ').replace(/\n/g, ''), clean((html.match(/<h1 class="hero-headline[^>]*>([\s\S]*?)<\/h1>/) || [])[1]), 'clicking EN must not bring back an older headline');
    assert.match(html, new RegExp(`<span class="ai-highlight signature">${word}</span>`), 'the page marks the same word');
    assert.match(landingSrc, /\? 'ai-highlight signature' : 'ai-highlight'/, 'the rebuilt headline keeps the class');
});

test('the hero body runs in a wide block, and the signature style outranks the earlier hero rules', () => {
    const last = css.slice(css.lastIndexOf('Landing hero, the last word'));
    assert.match(last, /\.lp-hero \.hero-copy \{ max-width: 62rem;/);
    assert.match(last, /\.lp-hero \.hero-subheadline \{\s*max-width: 60rem !important;/);
    assert.match(last, /\.lp-hero \.hero-headline \.ai-highlight\.signature \{[^}]*font-family: "Caveat"[^}]*!important/);
    assert.match(last, /\.hl-pair \{ white-space: nowrap; \}/, '"verify your" cannot be split across lines');
    assert.match(html, /<span class="hl-pair"><span class="ai-highlight signature">verify<\/span> your<\/span>/, 'the page groups the two words');
    assert.doesNotMatch(html.match(/<h1 class="hero-headline[\s\S]*?<\/h1>/)[0], /—/, 'no long dash in the headline');
    assert.match(html, /Turn noise <br class="hl-br">into proof and/, 'the middle line starts at "into proof"');
    assert.match(css, /max-width: 600px\) \{[^}]*\.hl-br \{ display: none; \}/, 'and the forced break is off on a phone');
    assert.match(landingSrc, /split\('\\n'\)/, 'the toggle keeps the break');
});

test('the page starts in the light theme, so the hero is not laid out twice when theme.js runs (a layout shift of 0.99 in Lighthouse)', () => {
    assert.match(html, /<html lang="en" data-theme="light">/);
});
