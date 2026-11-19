// Builds public/data/malaysia-states.geojson, the state and federal-territory outlines used by the Regional Map.
//
//   node scripts/build-malaysia-geojson.mjs <path to geoBoundaries-MYS-ADM1_simplified.geojson>
//
// Source: geoBoundaries gbOpen MYS ADM1 (https://www.geoboundaries.org), built from OpenStreetMap data (c) OpenStreetMap contributors,
// Open Data Commons Open Database License 1.0. The map credits OpenStreetMap contributors. This script trims the file for the browser:
// coordinates are rounded to 3 decimals (about 110 m), outlines are simplified (Douglas-Peucker), tiny islands are dropped, and each
// feature gets the name the app uses for the state (see functions/_lib/states.js).
import fs from 'node:fs';
import path from 'node:path';

const src = process.argv[2];
if (!src) { console.error('Usage: node scripts/build-malaysia-geojson.mjs <geoBoundaries MYS ADM1 geojson>'); process.exit(1); }

const NAMES = { Malacca: 'Melaka', Penang: 'Pulau Pinang' }; // the app's names for the two that differ
const TOLERANCE = 0.004;       // degrees (about 450 m): invisible at the zoom levels the map allows
const MIN_RING_AREA = 0.0004;  // square degrees (about 5 km2): smaller islands and slivers are dropped
const round = (n) => Math.round(n * 1000) / 1000;

function simplify(points, tol) {
    if (points.length < 4) return points;
    const keep = new Uint8Array(points.length); keep[0] = keep[points.length - 1] = 1;
    const stack = [[0, points.length - 1]];
    const dist = (p, a, b) => {
        const dx = b[0] - a[0], dy = b[1] - a[1];
        if (!dx && !dy) return Math.hypot(p[0] - a[0], p[1] - a[1]);
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
        return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
    };
    while (stack.length) {
        const [i, j] = stack.pop();
        let max = 0, idx = -1;
        for (let k = i + 1; k < j; k++) { const d = dist(points[k], points[i], points[j]); if (d > max) { max = d; idx = k; } }
        if (max > tol) { keep[idx] = 1; stack.push([i, idx], [idx, j]); }
    }
    return points.filter((_, i) => keep[i]);
}
const area = (ring) => { let a = 0; for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]; return Math.abs(a / 2); };

function trimPolygon(rings) {
    const out = [];
    rings.forEach((ring, i) => {
        if (i === 0 && area(ring) < MIN_RING_AREA) return;         // the outer ring is too small to keep
        let r = simplify(ring.map(([x, y]) => [round(x), round(y)]), TOLERANCE);
        r = r.filter((p, k) => k === 0 || p[0] !== r[k - 1][0] || p[1] !== r[k - 1][1]);
        if (r.length >= 4 && area(r) >= (i === 0 ? MIN_RING_AREA : MIN_RING_AREA / 4)) out.push(r);
    });
    return out;
}

const input = JSON.parse(fs.readFileSync(src, 'utf8'));
const features = input.features.map((f) => {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    let kept = polys.map(trimPolygon).filter((p) => p.length);
    if (!kept.length) { // never lose a whole state: keep its largest piece
        const biggest = polys.reduce((a, b) => (area(b[0]) > area(a[0]) ? b : a));
        kept = [[simplify(biggest[0].map(([x, y]) => [round(x), round(y)]), TOLERANCE)]];
    }
    const name = NAMES[f.properties.shapeName] || f.properties.shapeName;
    return { type: 'Feature', properties: { name }, geometry: kept.length === 1 ? { type: 'Polygon', coordinates: kept[0] } : { type: 'MultiPolygon', coordinates: kept } };
}).sort((a, b) => a.properties.name.localeCompare(b.properties.name));

const out = path.join('public', 'data', 'malaysia-states.geojson');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', attribution: 'geoBoundaries (OpenStreetMap contributors, ODbL 1.0)', features }));
console.log(`${features.length} features, ${(fs.statSync(out).size / 1024).toFixed(0)} KB -> ${out}`);
