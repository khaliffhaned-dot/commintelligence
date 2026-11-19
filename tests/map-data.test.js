import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { REGIONS } from '../functions/_lib/states.js';

const geo = JSON.parse(fs.readFileSync(new URL('../public/data/malaysia-states.geojson', import.meta.url), 'utf8'));
const coords = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).flatMap((poly) => poly.flatMap((ring) => ring));

test('state outlines: one shape for every state and territory the Regional Map counts, named exactly as the app names them', () => {
    const names = geo.features.map((f) => f.properties.name).sort();
    assert.deepEqual(names, REGIONS.map((r) => r.name).sort());
});

test('state outlines: valid shapes inside Malaysia, closed rings, and small enough to load quickly', () => {
    for (const f of geo.features) {
        assert.ok(['Polygon', 'MultiPolygon'].includes(f.geometry.type), f.properties.name);
        for (const [lng, lat] of coords(f.geometry)) {
            assert.ok(lng > 98 && lng < 120.5 && lat > 0.5 && lat < 7.5, `${f.properties.name} has a point outside Malaysia: ${lng}, ${lat}`);
        }
        for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) {
            for (const ring of poly) {
                assert.ok(ring.length >= 4, `${f.properties.name}: a ring has too few points`);
                assert.deepEqual(ring[0], ring[ring.length - 1], `${f.properties.name}: a ring is not closed`);
            }
        }
    }
    assert.ok(fs.statSync(new URL('../public/data/malaysia-states.geojson', import.meta.url)).size < 200 * 1024, 'the outline file stays under 200 KB');
});

test('state outlines: each state\'s marker position falls inside (or very near) its own outline, so the data and the centres agree', () => {
    const inside = (ring, [x, y]) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
    const polys = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
    for (const r of REGIONS) {
        const f = geo.features.find((x) => x.properties.name === r.name);
        const within = polys(f.geometry).some((poly) => inside(poly[0], [r.lng, r.lat]));
        const near = coords(f.geometry).some(([a, b]) => Math.hypot(a - r.lng, b - r.lat) < 0.25); // very small areas and coastal centres
        assert.ok(within || near, `${r.name}'s centre is not in or beside its outline`);
    }
});

test('maps use OpenStreetMap tiles, not CARTO\'s (which now stamps "API KEY REQUIRED" on every tile), and credit the boundary data', () => {
    const src = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    assert.ok(!/cartocdn\.com/.test(src), 'no CARTO tile URL remains');
    assert.match(src, /tile\.openstreetmap\.org/);
    assert.match(src, /State outlines: geoBoundaries, OpenStreetMap contributors/);
});
