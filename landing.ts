// Behaviour for the landing page. Everything here is an enhancement: the page reads fully without it (counters show their final numbers,
// the headline is in English, every tab panel but the first is hidden by the markup). Motion is limited to two moments, each played once:
// the counters counting up, and (in the map picture itself) a single sweep of the dots. Nothing else moves on its own, and under reduced
// motion neither moves; the language toggle, the tabs and the progress bar are not motion and still work.

export type HeadlineParts = [string, string, string]; // before, the highlighted word, after

/** The headline in each language the platform collects in. Parts, so the highlighted word keeps its style in every language. */
export const HEADLINES: Record<string, { lang: string; label: string; name: string; parts: HeadlineParts }> = {
    en: { lang: 'en', label: 'EN', name: 'English', parts: ['Turn noise \ninto proof and ', 'verify', '\u00a0your work’s real impact.'] },
    ms: { lang: 'ms', label: 'BM', name: 'Bahasa Melayu', parts: ['Fahami Suara Malaysia. ', 'Buktikan', ' Impak Anda.'] },
    zh: { lang: 'zh-Hans', label: '中文', name: '中文', parts: ['了解马来西亚在说什么，并', '证明', '您的工作成果'] },
        ta: { lang: 'ta', label: 'தமிழ்', name: 'தமிழ்', parts: ['மலேசியா என்ன பேசுகிறது என்பதை அறியுங்கள், உங்கள் பணி சாதித்ததை ', 'நிரூபியுங்கள்', ''] },
};

/** The paragraph under the headline, in each language, so the whole opening changes with the toggle. The Chinese and Tamil wording should be read by a native speaker. */
export const HERO_COPY: Record<string, { sub: string }> = {
    en: { sub: 'We capture Malaysian news in four languages every five minutes alongside your clients’ direct conversations on WhatsApp, Facebook Pages, Threads, and Telegram. Every mention stays tied to its original source, every race, religion, and royalty sensitivity is flagged, and every report is built on transparent evidence rather than black-box metrics.' },
    ms: { sub: 'Berita Malaysia dalam empat bahasa, dikumpul setiap lima minit, serta perbualan yang melibatkan klien anda: WhatsApp, Halaman Facebook, Threads dan Telegram mereka. Setiap sebutan dipetik bersama sumbernya, setiap cerita perkauman, agama dan diraja ditanda, dan setiap laporan serta draf ditulis dengan bukti di sebaliknya — bukan metrik kotak hitam.' },
    zh: { sub: '每五分钟收集马来语、英语、中文和泰米尔语的马来西亚新闻，并涵盖客户所处的对话：他们的 WhatsApp、Facebook 主页、Threads 和 Telegram。每条提及都附有来源，每条涉及种族、宗教与王室的报道都被标记，每份报告和草稿都写明背后的证据——而非黑箱指标。' },
    ta: { sub: 'ஐந்து நிமிடங்களுக்கு ஒருமுறை நான்கு மொழிகளில் மலேசிய செய்திகள் சேகரிக்கப்படுகின்றன; கூடவே உங்கள் வாடிக்கையாளர்கள் பங்கேற்கும் உரையாடல்களும்: அவர்களின் WhatsApp, Facebook பக்கம், Threads மற்றும் Telegram. ஒவ்வொரு குறிப்பும் அதன் ஆதாரத்துடன் பதிவு செய்யப்படுகிறது, இனம், மதம், அரசு தொடர்பான ஒவ்வொரு செய்தியும் குறிக்கப்படுகிறது, ஒவ்வொரு அறிக்கையும் வரைவும் அதன் பின்னணியில் உள்ள சான்றுகளுடன் எழுதப்படுகிறது — கருப்புப்பெட்டி அளவீடுகள் அல்ல.' },
};

/** The seven checks of the image review, in the order the sample scan walks through them, and what each one found in the sample. */
export const SCAN_STEPS: { key: string; label: string; found: 'none' | 'weak' | 'strong' }[] = [
    { key: 'faces', label: 'Faces and eyes', found: 'none' },
    { key: 'hands', label: 'Hands and fingers', found: 'weak' },
    { key: 'text', label: 'Text and logos', found: 'strong' },
    { key: 'background', label: 'Background', found: 'none' },
    { key: 'lighting', label: 'Lighting and shadows', found: 'none' },
    { key: 'objects', label: 'Objects and geometry', found: 'none' },
    { key: 'textures', label: 'Textures', found: 'none' },
];
export const SCAN_STEP_MS = 450;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
/** The number a counter shows `t` (0 to 1) of the way through its count: whole numbers, ending exactly on the target. */
export const countAt = (target: number, t: number) => Math.round(target * easeOutCubic(t));
/** How far down the page the reader is, 0 to 1. A page that fits the window is 0. */
export const scrollRatio = (scrollTop: number, scrollHeight: number, clientHeight: number) => {
    const room = scrollHeight - clientHeight;
    return room > 0 ? clamp01(scrollTop / room) : 0;
};
/** Which tab a key moves to (arrows wrap around, Home and End jump), or null for any other key. */
export function tabAfterKey(index: number, key: string, count: number): number | null {
    if (key === 'ArrowRight' || key === 'ArrowDown') return (index + 1) % count;
    if (key === 'ArrowLeft' || key === 'ArrowUp') return (index - 1 + count) % count;
    if (key === 'Home') return 0;
    if (key === 'End') return count - 1;
    return null;
}

export function initLanding(root: Document = document): void {
    const page = root.getElementById('landing-page');
    if (!page) return;
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

    // 1. Counters: count up once, when they come into view. The markup already holds the final number.
    const counters = Array.from(page.querySelectorAll<HTMLElement>('[data-count]'));
    const run = (el: HTMLElement) => {
        const target = Number(el.dataset.count);
        if (!Number.isFinite(target)) return;
        const t0 = performance.now(), ms = 1100;
        const step = (now: number) => {
            const t = (now - t0) / ms;
            el.textContent = String(countAt(target, t));
            if (t < 1) requestAnimationFrame(step); else el.textContent = String(target);
        };
        el.textContent = '0';
        requestAnimationFrame(step);
    };
    if (!reduced && 'IntersectionObserver' in window && counters.length) {
        const io = new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); run(e.target as HTMLElement); } }), { threshold: 0.6 });
        counters.forEach((c) => io.observe(c));
    }

    // 2. The headline in four languages.
    const h1 = page.querySelector<HTMLElement>('.hero-headline');
    const buttons = Array.from(page.querySelectorAll<HTMLButtonElement>('[data-lang-btn]'));
    const show = (key: string) => {
        const h = HEADLINES[key];
        if (!h1 || !h) return;
        h1.textContent = '';
        const [before, word, after] = h.parts;
        // a newline in the text is a line break that only applies on a wide screen (the .hl-br rule hides it on a phone)
        before.split('\n').forEach((t, i) => { if (i) { const br = root.createElement('br'); br.className = 'hl-br'; h1.appendChild(br); } if (t) h1.appendChild(root.createTextNode(t)); });
        // the signature style is a handwriting font with Latin letters only, so the Chinese and Tamil words keep the plain highlight
        const hi = root.createElement('span'); hi.className = /^[\p{Script=Latin}\s]+$/u.test(word) ? 'ai-highlight signature' : 'ai-highlight'; hi.textContent = word;
        // a word joined to the highlight by a no-break space (\u00a0) stays on its line with it: "verify your"
        const glue = after.match(/^\u00a0[^\s\u00a0]+/)?.[0] ?? '';
        if (glue) { const pair = root.createElement('span'); pair.className = 'hl-pair'; pair.append(hi, root.createTextNode(glue.replace('\u00a0', ' '))); h1.appendChild(pair); }
        else h1.appendChild(hi);
        if (after.length > glue.length) h1.appendChild(root.createTextNode(after.slice(glue.length)));
        h1.lang = h.lang;
        const c = HERO_COPY[key];
        const sub = page.querySelector<HTMLElement>('.hero-subheadline');
        if (c && sub) { sub.textContent = c.sub; sub.lang = h.lang; }
        buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.langBtn === key)));
    };
    buttons.forEach((b) => b.addEventListener('click', () => show(b.dataset.langBtn || 'en')));

    // 3. The product tour: tabs, with arrow keys.
    const tabs = Array.from(page.querySelectorAll<HTMLElement>('.tour [role="tab"]'));
    const panels = Array.from(page.querySelectorAll<HTMLElement>('.tour [role="tabpanel"]'));
    // The image-authenticity scan: sample data only, nothing is sent anywhere. It plays when the tab is first opened and on "Re-scan".
    const scan = page.querySelector<HTMLElement>('[data-scan]');
    let timers: number[] = [];
    let scanned = false;
    let waiting = false;
    const finishScan = () => {
        if (!scan) return;
        scan.classList.remove('is-scanning');
        SCAN_STEPS.forEach((s) => {
            scan.querySelector(`[data-step="${s.key}"]`)?.classList.add('is-done', ...(s.found === 'none' ? [] : [s.found === 'strong' ? 'is-strong' : 'is-hit']));
            scan.querySelector(`[data-box="${s.key}"]`)?.classList.add('is-on');
        });
    };
    const startScan = () => {
        if (!scan) return;
        timers.forEach((t) => clearTimeout(t)); timers = [];
        scan.querySelectorAll('.is-done, .is-on, .is-hit, .is-strong').forEach((el) => el.classList.remove('is-done', 'is-on', 'is-hit', 'is-strong'));
        if (reduced) { finishScan(); return; } // results show instantly, no sweep
        scan.classList.add('is-scanning');
        SCAN_STEPS.forEach((s, n) => timers.push(window.setTimeout(() => {
            scan.querySelector(`[data-step="${s.key}"]`)?.classList.add('is-done', ...(s.found === 'none' ? [] : [s.found === 'strong' ? 'is-strong' : 'is-hit']));
            scan.querySelector(`[data-box="${s.key}"]`)?.classList.add('is-on');
            if (n === SCAN_STEPS.length - 1) scan.classList.remove('is-scanning');
        }, (n + 1) * SCAN_STEP_MS)));
    };
    scan?.querySelector('[data-rescan]')?.addEventListener('click', startScan);

    const select = (i: number, focus = false) => {
        tabs.forEach((t, n) => { t.setAttribute('aria-selected', String(n === i)); t.tabIndex = n === i ? 0 : -1; });
        panels.forEach((p, n) => { p.hidden = n !== i; });
        if (focus) tabs[i].focus();
        // The sample scan plays once, when its panel is first on screen (it may be the panel shown first, below the fold).
        if (scan && panels[i]?.contains(scan) && !scanned && !waiting) {
            const play = () => { scanned = true; startScan(); };
            if ('IntersectionObserver' in window) {
                waiting = true;
                const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { io.disconnect(); waiting = false; if (!scanned) play(); } });
                io.observe(scan);
            } else play();
        }
    };
    tabs.forEach((t, i) => {
        t.addEventListener('click', () => select(i));
        t.addEventListener('keydown', (e) => { const to = tabAfterKey(i, (e as KeyboardEvent).key, tabs.length); if (to !== null) { e.preventDefault(); select(to, true); } });
    });
    if (tabs.length) select(0);

    // 3b. Sample dashboard figures: a click shows the stored articles behind the number (sample data, nothing is fetched).
    const sourceBtns = Array.from(page.querySelectorAll<HTMLButtonElement>('[data-source]'));
    const sourceLists = Array.from(page.querySelectorAll<HTMLElement>('.source-list'));
    const sourceHint = page.querySelector<HTMLElement>('.source-hint');
    const showSource = (id: string | null) => {
        sourceLists.forEach((l) => { l.hidden = l.id !== id; });
        sourceBtns.forEach((b) => b.setAttribute('aria-expanded', String(b.dataset.source === id)));
        if (sourceHint) sourceHint.hidden = id !== null;
    };
    sourceBtns.forEach((b) => b.addEventListener('click', () => showSource(b.getAttribute('aria-expanded') === 'true' ? null : b.dataset.source || null)));
    page.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Escape') showSource(null); });

    // 3c. FAQ: topic chips show only the questions for that topic.
    const chips = Array.from(page.querySelectorAll<HTMLButtonElement>('[data-faq-filter]'));
    const faqItems = Array.from(page.querySelectorAll<HTMLElement>('[data-faq-topic]'));
    chips.forEach((chip) => chip.addEventListener('click', () => {
        const topic = chip.dataset.faqFilter || 'all';
        chips.forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
        faqItems.forEach((d) => { d.hidden = topic !== 'all' && d.dataset.faqTopic !== topic; });
    }));

    // 4. A thin reading-progress bar at the top of the page.
    const bar = page.querySelector<HTMLElement>('.scroll-progress__bar');
    if (bar) {
        let queued = false;
        const update = () => { queued = false; const el = root.documentElement; bar.style.transform = `scaleX(${scrollRatio(el.scrollTop || window.scrollY, el.scrollHeight, el.clientHeight).toFixed(4)})`; };
        window.addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(update); } }, { passive: true });
        update();
    }

}
