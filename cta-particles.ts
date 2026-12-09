// The closing band's backdrop: a few dozen soft particles drifting slowly and joined by faint lines when they pass close, drawn on one
// canvas behind the glass card. It reuses the particle maths of the page background (landing-bg.ts). It pauses when the band is off
// screen or the tab is hidden, costs nothing when the person asks for reduced motion (one still picture), and takes no clicks.
import { makeParticles, advance, links } from './landing-bg';

export function initCtaParticles(band: HTMLElement): void {
    const canvas = band.querySelector<HTMLCanvasElement>('.cta-band__canvas');
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, ps: ReturnType<typeof makeParticles> = [], raf = 0, last = 0, running = false, onScreen = false;

    const size = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2), r = band.getBoundingClientRect();
        w = Math.max(1, Math.round(r.width)); h = Math.max(1, Math.round(r.height));
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ps = makeParticles(Math.max(18, Math.min(46, Math.round((w * h) / 14000))), w, h);
        for (const p of ps) { p.vx *= 0.6; p.vy *= 0.6; p.r += 0.6; } // slower and a little larger than the page background
        draw();
    };
    const draw = () => {
        ctx.clearRect(0, 0, w, h);
        const reach = Math.min(170, Math.max(110, w / 7));
        for (const l of links(ps, reach)) {
            ctx.strokeStyle = `rgba(165, 180, 252, ${(l.k * 0.28).toFixed(3)})`; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(ps[l.a].x, ps[l.a].y); ctx.lineTo(ps[l.b].x, ps[l.b].y); ctx.stroke();
        }
        for (const p of ps) { ctx.fillStyle = p.hue === 'red' ? 'rgba(252, 165, 165, 0.7)' : 'rgba(199, 210, 254, 0.7)'; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill(); }
    };
    const frame = (now: number) => {
        if (!running) return;
        const dt = last ? (now - last) / 1000 : 0; last = now;
        advance(ps, dt, w, h); draw();
        raf = requestAnimationFrame(frame);
    };
    const start = () => { if (reduced || running || !onScreen || document.hidden) return; running = true; last = 0; raf = requestAnimationFrame(frame); };
    const stop = () => { running = false; cancelAnimationFrame(raf); };

    window.addEventListener('resize', size);
    size();
    if (reduced) return;
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
    if ('IntersectionObserver' in window) new IntersectionObserver((es) => { onScreen = es[0].isIntersecting; onScreen ? start() : stop(); }).observe(band);
    else { onScreen = true; start(); }
}
