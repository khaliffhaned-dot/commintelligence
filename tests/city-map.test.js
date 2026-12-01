import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
// the worker address is a bundler import (?url); for this test it is just a string
const src = read('../city-map.ts').replace(/^import workerUrl from [^\n]*\n/m, "const workerUrl = '/worker.mjs';\n");
const C = await import('data:text/javascript;base64,' + Buffer.from(transformSync(src, { loader: 'ts', format: 'esm' }).code).toString('base64'));
const REGIONS = fs.readFileSync(new URL('../functions/_lib/states.js', import.meta.url), 'utf8');

test('every region the API can return has a main city to fly into, inside Malaysia', () => {
    const names = [...REGIONS.matchAll(/\{ name: '([^']+)', re:/g)].map((m) => m[1]);
    assert.equal(names.length, 16);
    for (const n of names) {
        const c = C.CITY_VIEW[n];
        assert.ok(c, n + ' has a city');
        assert.ok(c.lat > 0.5 && c.lat < 7.5 && c.lng > 99 && c.lng < 120, n + ' is in Malaysia');
    }
});

test('a city is on the same pane as its region: the Peninsula flies in the west pane and Borneo in the east', () => {
    const [west, east] = C.PANES;
    for (const n of ['Kuala Lumpur', 'Selangor', 'Pulau Pinang', 'Johor', 'Perlis', 'Kelantan']) assert.ok(west.belongs(C.CITY_VIEW[n].lng), n);
    for (const n of ['Sabah', 'Sarawak', 'Labuan']) assert.ok(east.belongs(C.CITY_VIEW[n].lng), n);
});

test('a region without a listed city flies to its own point, so nothing is a dead click', () => {
    assert.deepEqual(C.cityFor({ name: 'Somewhere New', lat: 4.1, lng: 102.2 }), { city: 'Somewhere New', lng: 102.2, lat: 4.1 });
    assert.equal(C.cityFor({ name: 'Sarawak', lat: 2, lng: 113 }).city, 'Kuching');
});

test('circle size follows the article count: area, not width, between 16 and 46 pixels', () => {
    assert.equal(C.circleSize(0, 100), 16);
    assert.equal(C.circleSize(100, 100), 46);
    assert.equal(C.circleSize(25, 100), 31, 'a quarter of the articles is half the diameter, a quarter of the area');
    assert.equal(C.circleSize(0, 0), 16, 'no maximum yet does not divide by zero');
});

test('the map talks to exactly one host, and the policy allows exactly that host', () => {
    assert.equal(C.TILE_HOST, 'https://tiles.openfreemap.org');
    assert.ok(C.STYLE_URL.startsWith(C.TILE_HOST + '/'));
    const headers = read('../public/_headers');
    assert.ok(headers.includes('connect-src') && headers.includes(C.TILE_HOST));
    assert.equal((headers.match(/tiles\.openfreemap\.org/g) || []).length, 1, 'once, in connect-src and nowhere else');
});

test('without WebGL the panes list their regions instead of going blank, and the library loads only when the dashboard opens', () => {
    const s = read('../city-map.ts');
    assert.match(s, /The 3D map needs WebGL, which this browser has turned off\./);
    assert.match(s, /catch \{ return fallback\(present, opts\); \}/);
    assert.match(s, /await import\('maplibre-gl'\)/, 'a dynamic import: not in the first load');
    assert.match(read('../vite.config.ts'), /optimizeDeps: \{ exclude: \['maplibre-gl'\] \}/, 'and development finds its worker');
    assert.ok(!/innerHTML/.test(s), 'region names are set as text');
});
