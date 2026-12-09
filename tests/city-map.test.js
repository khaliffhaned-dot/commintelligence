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

test('one frame holds the whole country: every city, Peninsula and Borneo, is inside it', () => {
    assert.equal(C.PANES.length, 1);
    const [w, s, e, n] = [C.PANES[0].bounds[0][0], C.PANES[0].bounds[0][1], C.PANES[0].bounds[1][0], C.PANES[0].bounds[1][1]];
    for (const [name, c] of Object.entries(C.CITY_VIEW)) assert.ok(c.lng > w && c.lng < e && c.lat > s && c.lat < n, name + ' is inside the frame');
    assert.ok(C.PANES[0].belongs(100) && C.PANES[0].belongs(117), 'and every region belongs to it');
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

test('when the map cannot be drawn the panes list their regions instead of going blank, say why, log the error, and the library loads only when the dashboard opens', () => {
    const s = read('../city-map.ts');
    assert.match(s, /The 3D map needs WebGL 2, which this browser or device does not provide/);
    assert.match(s, /could not be loaded, usually a dropped connection/);
    assert.match(s, /console\.error\('city map: the map library did not load', e\); return fallback\(present, opts, 'load'\)/);
    assert.match(s, /console\.error\('city map: the map could not start', e\)/);
    assert.match(s, /\/webgl\/i\.test\(/, 'MapLibre 6 names WebGL 2 in its error, so that is told apart from other failures');
    assert.match(s, /if \(why !== 'webgl'\)[^]*?Try again/, 'a retry is offered unless the browser cannot draw the map at all');
    assert.match(s, /await import\('maplibre-gl'\)/, 'a dynamic import: not in the first load');
    assert.match(read('../vite.config.ts'), /optimizeDeps: \{ exclude: \['maplibre-gl'\] \}/, 'and development finds its worker');
    assert.ok(!/innerHTML/.test(s), 'region names are set as text');
});
