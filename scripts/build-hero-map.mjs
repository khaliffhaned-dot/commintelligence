// Builds public/hero-map.svg: the landing page's decorative map of Malaysia, with a pulsing dot at the centre of each state and territory.
//
//   node scripts/build-hero-map.mjs
//
// The outlines are the same geoBoundaries data as the Regional Map (public/data/malaysia-states.geojson), simplified further for a small
// picture. The dots are decoration: they carry no data and the picture says so (it is shown with an empty alt text). The animation is CSS
// inside the SVG and stops under prefers-reduced-motion.
import fs from 'node:fs';
import { REGIONS } from '../functions/_lib/states.js';

const geo = JSON.parse(fs.readFileSync('public/data/malaysia-states.geojson', 'utf8'));
const W = 1000, H = 330, PAD = 16;
const LNG = [99.5, 119.5], LAT = [0.7, 7.5];
const kx = (W - 2 * PAD) / (LNG[1] - LNG[0]);
const ky = (H - 2 * PAD) / (LAT[1] - LAT[0]);
const k = Math.min(kx, ky); // equal scale on both axes so the country keeps its shape
const offX = (W - (LNG[1] - LNG[0]) * k) / 2, offY = (H - (LAT[1] - LAT[0]) * k) / 2;
const px = (lng) => +(offX + (lng - LNG[0]) * k).toFixed(1);
const py = (lat) => +(offY + (LAT[1] - lat) * k).toFixed(1);

function simplify(points, tol) {
    if (points.length < 4) return points;
    const keep = new Uint8Array(points.length); keep[0] = keep[points.length - 1] = 1;
    const dist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1]; if (!dx && !dy) return Math.hypot(p[0] - a[0], p[1] - a[1]); const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)); };
    const stack = [[0, points.length - 1]];
    while (stack.length) { const [i, j] = stack.pop(); let max = 0, idx = -1; for (let m = i + 1; m < j; m++) { const d = dist(points[m], points[i], points[j]); if (d > max) { max = d; idx = m; } } if (max > tol) { keep[idx] = 1; stack.push([i, idx], [idx, j]); } }
    return points.filter((_, i) => keep[i]);
}
const area = (r) => { let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return Math.abs(a / 2); };

const parts = [];
for (const f of geo.features) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) {
        const outer = poly[0];
        if (area(outer) < 0.01) continue; // islands too small to see at this size
        const ring = simplify(outer, 0.025);
        if (ring.length < 4) continue;
        parts.push('M' + ring.map(([x, y]) => `${px(x)} ${py(y)}`).join('L') + 'Z');
    }
}

const dots = REGIONS.map((r, i) => `<g class="d" style="animation-delay:${((i * 0.37) % 3.2).toFixed(2)}s"><circle class="halo" cx="${px(r.lng)}" cy="${py(r.lat)}" r="4"/><circle class="core" cx="${px(r.lng)}" cy="${py(r.lat)}" r="3.2"/></g>`).join('');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
<style>
.land{fill:#c81e1e;fill-opacity:.07;stroke:#868e96;stroke-opacity:.55;stroke-width:1;stroke-linejoin:round}
.core{fill:#c81e1e}
.halo{fill:none;stroke:#c81e1e;stroke-width:1.5;transform-box:fill-box;transform-origin:center;animation:pulse 1.6s ease-out 2 both;animation-delay:inherit}
.d{animation-delay:inherit}
@keyframes pulse{0%{transform:scale(1);opacity:.75}70%,100%{transform:scale(4.2);opacity:0}}
@media (prefers-reduced-motion:reduce){.halo{animation:none;opacity:.25;transform:scale(2)}}
</style>
<path class="land" d="${parts.join('')}"/>
${dots}
</svg>
`;
fs.writeFileSync('public/hero-map.svg', svg);
console.log(`${parts.length} shapes, ${REGIONS.length} dots, ${(svg.length / 1024).toFixed(1)} KB -> public/hero-map.svg`);
