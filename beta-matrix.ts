// The early-access box's backdrop: a few columns of small characters (English, Malay, Chinese and Tamil words and digits) falling slowly
// behind the glass card, brightest at the head and fading up the trail. Faint on purpose: it adds depth, never competes with the text.
// It pauses when the box is off screen or the tab is hidden, runs at 30 frames a second, takes no clicks, and under reduced motion is
// one still picture.

export const GLYPHS = Array.from('PRVAiL01<>/{}新闻情感风险செய்திஉணர்வுberitasentimenrisiko');

export type Column = { x: number; head: number; speed: number; trail: number; chars: string[] };

/** Columns spaced `gap` apart, each with its own speed, trail length and starting depth. `rand` makes it testable. */
export function makeColumns(w: number, h: number, gap = 24, row = 16, rand: () => number = Math.random): Column[] {
    const rows = Math.ceil(h / row), n = Math.max(1, Math.floor(w / gap));
    return Array.from({ length: n }, (_, i) => ({
        x: i * gap + gap / 2,
        head: Math.floor(rand() * (rows + 12)) - 12,
        speed: 2.2 + rand() * 3.4, // rows per second: slow
        trail: 7 + Math.floor(rand() * 9),
        chars: Array.from({ length: rows + 24 }, () => GLYPHS[Math.floor(rand() * GLYPHS.length)]),
    }));
}

export function initBetaMatrix(box: HTMLElement): void {
    if (box.querySelector('.lp-beta__matrix')) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'lp-beta__matrix'; canvas.setAttribute('aria-hidden', 'true');
    box.prepend(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) { canvas.remove(); return; }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ROW = 16, GAP = 24;
    let w = 0, h = 0, cols: Column[] = [], raf = 0, last = 0, running = false, onScreen = false;

    const size = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2), r = box.getBoundingClientRect();
        w = Math.max(1, Math.round(r.width)); h = Math.max(1, Math.round(r.height));
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        cols = makeColumns(w, h, GAP, ROW);
        draw();
    };
    const draw = () => {
        ctx.clearRect(0, 0, w, h);
        ctx.font = '13px "IBM Plex Mono", ui-monospace, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (const c of cols) {
            const hr = Math.floor(c.head);
            for (let k = 0; k < c.trail; k++) {
                const r = hr - k; if (r < 0) continue;
                const y = r * ROW + ROW / 2; if (y > h + ROW) continue;
                const a = k === 0 ? 0.5 : 0.28 * (1 - k / c.trail);
                ctx.fillStyle = k === 0 ? `rgba(209, 250, 229, ${a})` : `rgba(94, 234, 212, ${a.toFixed(3)})`;
                ctx.fillText(c.chars[r % c.chars.length], c.x, y);
            }
        }
    };
    const frame = (now: number) => {
        if (!running) return;
        raf = requestAnimationFrame(frame);
        if (now - last < 33) return; // about 30 frames a second
        const dt = last ? Math.min((now - last) / 1000, 0.1) : 0; last = now;
        const rows = Math.ceil(h / ROW);
        for (const c of cols) {
            c.head += c.speed * dt;
            if (c.head - c.trail > rows) { c.head = -Math.floor(Math.random() * 10); c.speed = 2.2 + Math.random() * 3.4; }
            if (Math.random() < dt * 0.6) c.chars[Math.floor(Math.random() * c.chars.length)] = GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
        }
        draw();
    };
    const start = () => { if (reduced || running || !onScreen || document.hidden) return; running = true; last = 0; raf = requestAnimationFrame(frame); };
    const stop = () => { running = false; cancelAnimationFrame(raf); };

    window.addEventListener('resize', size);
    size();
    if (reduced) return;
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
    if ('IntersectionObserver' in window) new IntersectionObserver((es) => { onScreen = es[0].isIntersecting; onScreen ? start() : stop(); }).observe(box);
    else { onScreen = true; start(); }
}
