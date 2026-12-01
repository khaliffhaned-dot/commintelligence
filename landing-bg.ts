// The landing page's living background: drifting particles joined into a network, hexagon rings, a faint grid and small data packets
// travelling along the links. It is drawn on one canvas behind the page, pauses when the page is hidden or scrolled away,
// follows the pointer a little, and is a single still picture for anyone who asks for reduced motion.

export type Particle = { x: number; y: number; vx: number; vy: number; r: number; hue: 'teal' | 'red' };
export type Hex = { x: number; y: number; size: number; rot: number; spin: number; vy: number };

/** How many particles suit a screen: more on big screens, never so many that a phone struggles. */
export function particleCount(w: number, h: number): number {
    return Math.max(28, Math.min(90, Math.round((w * h) / 17000)));
}

export function makeParticles(n: number, w: number, h: number, rand: () => number = Math.random): Particle[] {
    return Array.from({ length: n }, () => ({
        x: rand() * w, y: rand() * h,
        vx: (rand() - 0.5) * 22, vy: (rand() - 0.5) * 22, // pixels per second: a slow drift
        r: 1 + rand() * 1.8, hue: rand() < 0.14 ? 'red' : 'teal',
    }));
}

export function makeHexes(n: number, w: number, h: number, rand: () => number = Math.random): Hex[] {
    return Array.from({ length: n }, () => ({ x: rand() * w, y: rand() * h, size: 26 + rand() * 46, rot: rand() * Math.PI, spin: (rand() - 0.5) * 0.12, vy: -(3 + rand() * 6) }));
}

/** Moves every particle for dt seconds. A particle leaving one edge comes back in at the opposite edge. */
export function advance(ps: Particle[], dt: number, w: number, h: number): void {
    const step = Math.min(dt, 0.05); // a long pause (switching tabs) must not throw everything across the screen
    for (const p of ps) {
        p.x += p.vx * step; p.y += p.vy * step;
        if (p.x < -10) p.x = w + 10; else if (p.x > w + 10) p.x = -10;
        if (p.y < -10) p.y = h + 10; else if (p.y > h + 10) p.y = -10;
    }
}

/** Pairs of particle indexes close enough to be joined, with how strong (1 touching, 0 at the limit) the link is. */
export function links(ps: Particle[], maxDist: number): { a: number; b: number; k: number }[] {
    const out: { a: number; b: number; k: number }[] = [], m2 = maxDist * maxDist;
    for (let a = 0; a < ps.length; a++) for (let b = a + 1; b < ps.length; b++) {
        const dx = ps[a].x - ps[b].x, dy = ps[a].y - ps[b].y, d2 = dx * dx + dy * dy;
        if (d2 < m2) out.push({ a, b, k: 1 - Math.sqrt(d2) / maxDist });
    }
    return out;
}

const TEAL = '45, 212, 191', RED = '229, 62, 62';

/**
 * @param gain how strongly to draw. The alphas below were chosen for a dark page, where a faint teal glows; on a light one the same
 *   values are invisible, so the hero passes a larger gain. `a(x)` is every alpha in this file, scaled and kept within range.
 */
export function initLandingBackground(canvas: HTMLCanvasElement, host: HTMLElement, gain = 1) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const alpha = (v: number) => Math.min(1, v * gain).toFixed(3);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, dpr = 1, ps: Particle[] = [], hexes: Hex[] = [], raf = 0, last = 0, running = false, onScreen = true, t = 0;
    const pointer = { x: -9999, y: -9999 };
    const packets: { a: number; b: number; p: number; speed: number }[] = [];

    const size = () => {
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        w = window.innerWidth; h = window.innerHeight;
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ps = makeParticles(particleCount(w, h), w, h);
        hexes = makeHexes(w < 700 ? 3 : 6, w, h);
        packets.length = 0;
        draw(0);
    };

    const hexPath = (x: number, y: number, s: number, rot: number) => {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) { const a = rot + (i * Math.PI) / 3, px = x + Math.cos(a) * s, py = y + Math.sin(a) * s; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
        ctx.closePath();
    };

    function draw(dt: number) {
        ctx!.clearRect(0, 0, w, h);
        // a faint grid that slowly slides, like a circuit board
        const g = 64, off = reduced ? 0 : (t * 6) % g;
        ctx!.strokeStyle = `rgba(${TEAL}, ${alpha(0.025)})`; ctx!.lineWidth = 1; ctx!.beginPath();
        for (let x = -off; x < w; x += g) { ctx!.moveTo(x, 0); ctx!.lineTo(x, h); }
        for (let y = -off; y < h; y += g) { ctx!.moveTo(0, y); ctx!.lineTo(w, y); }
        ctx!.stroke();
        // hexagon rings
        for (const hx of hexes) {
            if (!reduced && dt) { hx.rot += hx.spin * dt; hx.y += hx.vy * dt; if (hx.y < -hx.size) hx.y = h + hx.size; }
            hexPath(hx.x, hx.y, hx.size, hx.rot);
            ctx!.strokeStyle = `rgba(${TEAL}, ${alpha(0.05)})`; ctx!.lineWidth = 1.2; ctx!.stroke();
            hexPath(hx.x, hx.y, hx.size * 0.55, -hx.rot);
            ctx!.strokeStyle = `rgba(${TEAL}, ${alpha(0.03)})`; ctx!.stroke();
        }
        // the network
        const ls = links(ps, Math.min(150, Math.max(110, w / 9)));
        for (const l of ls) {
            ctx!.strokeStyle = `rgba(${TEAL}, ${alpha(l.k * 0.12)})`; ctx!.lineWidth = 1;
            ctx!.beginPath(); ctx!.moveTo(ps[l.a].x, ps[l.a].y); ctx!.lineTo(ps[l.b].x, ps[l.b].y); ctx!.stroke();
        }
        // data packets travelling along some links
        if (!reduced && dt) {
            if (packets.length < 8 && ls.length && Math.random() < 0.06) { const l = ls[Math.floor(Math.random() * ls.length)]; packets.push({ a: l.a, b: l.b, p: 0, speed: 0.5 + Math.random() * 0.6 }); }
            for (let i = packets.length - 1; i >= 0; i--) {
                const k = packets[i]; k.p += k.speed * dt;
                if (k.p >= 1) { packets.splice(i, 1); continue; }
                const a = ps[k.a], b = ps[k.b], x = a.x + (b.x - a.x) * k.p, y = a.y + (b.y - a.y) * k.p;
                ctx!.fillStyle = `rgba(${TEAL}, ${alpha(0.55)})`; ctx!.beginPath(); ctx!.arc(x, y, 1.8, 0, 6.2832); ctx!.fill();
            }
        }
        // the nodes, and lines from near particles to the pointer
        for (const p of ps) {
            const c = p.hue === 'red' ? RED : TEAL;
            const dx = p.x - pointer.x, dy = p.y - pointer.y, d = Math.sqrt(dx * dx + dy * dy);
            if (d < 160) { ctx!.strokeStyle = `rgba(${c}, ${alpha((1 - d / 160) * 0.25)})`; ctx!.beginPath(); ctx!.moveTo(p.x, p.y); ctx!.lineTo(pointer.x, pointer.y); ctx!.stroke(); }
            ctx!.fillStyle = `rgba(${c}, ${alpha(0.45)})`; ctx!.beginPath(); ctx!.arc(p.x, p.y, p.r * 0.85, 0, 6.2832); ctx!.fill();
        }
    }

    const frame = (now: number) => {
        if (!running) return;
        const dt = last ? (now - last) / 1000 : 0; last = now; t += Math.min(dt, 0.05);
        advance(ps, dt, w, h);
        draw(Math.min(dt, 0.05));
        raf = requestAnimationFrame(frame);
    };
    const start = () => { if (reduced || running || !onScreen || document.hidden) return; running = true; last = 0; raf = requestAnimationFrame(frame); };
    const stop = () => { running = false; cancelAnimationFrame(raf); };

    window.addEventListener('resize', () => { size(); });
    if (!reduced) {
        window.addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; }, { passive: true });
        window.addEventListener('pointerleave', () => { pointer.x = pointer.y = -9999; });
        document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
        if ('IntersectionObserver' in window) new IntersectionObserver((es) => { onScreen = es[0].isIntersecting; onScreen ? start() : stop(); }).observe(host);
    }
    size();
    start();
}
