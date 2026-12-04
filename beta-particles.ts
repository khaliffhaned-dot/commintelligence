// The early-access box's backdrop: slow drifting particles in the colours of the Jalur Gemilang (red #CC0001, white, blue #010066,
// yellow #FFCC00), joined by faint lines when they pass close, drawn on one canvas behind the glass card. It pauses when the box is
// off screen or the tab is hidden, runs at about 30 frames a second, takes no clicks, and is one still picture under reduced motion.
import { advance } from './landing-bg';

export const FLAG = [
    { rgb: '204, 0, 1', weight: 0.26 },      // red
    { rgb: '255, 255, 255', weight: 0.34 },  // white
    { rgb: '1, 0, 102', weight: 0.16 },      // blue, given a pale ring so it reads on the dark blue
    { rgb: '255, 204, 0', weight: 0.24 },    // yellow
] as const;

export type FlagParticle = { x: number; y: number; vx: number; vy: number; r: number; c: number };

export function colourFor(u: number): number {
    let s = 0;
    for (let i = 0; i < FLAG.length; i++) { s += FLAG[i].weight; if (u < s) return i; }
    return FLAG.length - 1;
}

export function makeFlagParticles(n: number, w: number, h: number, rand: () => number = Math.random): FlagParticle[] {
    return Array.from({ length: n }, () => ({
        x: rand() * w, y: rand() * h,
        vx: (rand() - 0.5) * 16, vy: (rand() - 0.5) * 16, // pixels a second: a slow drift
        r: 1.6 + rand() * 2.2, c: colourFor(rand()),
    }));
}

export function initBetaParticles(box: HTMLElement): void {
    if (box.querySelector('.lp-beta__particles')) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'lp-beta__particles'; canvas.setAttribute('aria-hidden', 'true');
    box.prepend(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) { canvas.remove(); return; }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, ps: FlagParticle[] = [], raf = 0, last = 0, running = false, onScreen = false, scan = 0;

    const size = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2), r = box.getBoundingClientRect();
        w = Math.max(1, Math.round(r.width)); h = Math.max(1, Math.round(r.height));
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ps = makeFlagParticles(Math.max(22, Math.min(60, Math.round((w * h) / 9000))), w, h);
        draw();
    };
    const draw = () => {
        ctx.clearRect(0, 0, w, h);
        // a faint circuit-board grid and one slow scan band
        ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(120, 160, 255, 0.07)'; ctx.beginPath();
        for (let x = 0; x <= w; x += 32) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); }
        for (let y = 0; y <= h; y += 32) { ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); }
        ctx.stroke();
        const sy = scan % (h + 160) - 80, g = ctx.createLinearGradient(0, sy - 60, 0, sy + 60);
        g.addColorStop(0, 'rgba(120, 160, 255, 0)'); g.addColorStop(0.5, 'rgba(120, 160, 255, 0.10)'); g.addColorStop(1, 'rgba(120, 160, 255, 0)');
        ctx.fillStyle = g; ctx.fillRect(0, sy - 60, w, 120);
        const reach = Math.min(150, Math.max(100, w / 7)), m2 = reach * reach;
        ctx.lineWidth = 1;
        for (let a = 0; a < ps.length; a++) for (let b = a + 1; b < ps.length; b++) {
            const dx = ps[a].x - ps[b].x, dy = ps[a].y - ps[b].y, d2 = dx * dx + dy * dy;
            if (d2 >= m2) continue;
            ctx.strokeStyle = `rgba(147, 180, 255, ${((1 - Math.sqrt(d2) / reach) * 0.28).toFixed(3)})`;
            ctx.beginPath(); ctx.moveTo(ps[a].x, ps[a].y); ctx.lineTo(ps[b].x, ps[b].y); ctx.stroke();
        }
        for (const p of ps) {
            const rgb = FLAG[p.c].rgb;
            ctx.fillStyle = `rgba(${rgb}, 0.9)`; ctx.beginPath();
            if (p.r > 2.8) ctx.rect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2); else ctx.arc(p.x, p.y, p.r, 0, 6.2832); // nodes: squares and dots
            ctx.fill();
            if (p.c === 2) { ctx.strokeStyle = 'rgba(160, 190, 255, 0.7)'; ctx.stroke(); }
        }
    };
    const frame = (now: number) => {
        if (!running) return;
        raf = requestAnimationFrame(frame);
        if (now - last < 33) return;
        const dt = last ? (now - last) / 1000 : 0; last = now;
        advance(ps as any, dt, w, h); scan += dt * 40; draw();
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
