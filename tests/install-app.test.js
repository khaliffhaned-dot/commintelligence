import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const { installState } = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../install-app.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));

test('install state: nothing to offer once installed, the real prompt where there is one, a hint on iPhone, and nothing elsewhere', () => {
    assert.equal(installState({ standalone: true, hasPrompt: true, ios: false }), 'installed');
    assert.equal(installState({ standalone: false, hasPrompt: true, ios: false }), 'prompt');
    assert.equal(installState({ standalone: false, hasPrompt: false, ios: true }), 'ios');
    assert.equal(installState({ standalone: false, hasPrompt: false, ios: false }), 'none');
});
test('the manifest, icons, service worker and offline page are all there and agree', () => {
    const m = JSON.parse(read('../public/manifest.webmanifest'));
    assert.equal(m.display, 'standalone'); assert.equal(m.scope, '/'); assert.ok(m.start_url.startsWith('/'));
    assert.ok(m.icons.some((i) => i.sizes === '192x192') && m.icons.some((i) => i.sizes === '512x512') && m.icons.some((i) => i.purpose === 'maskable'));
    for (const i of m.icons) { const b = fs.readFileSync(new URL('../public' + i.src, import.meta.url)); assert.equal(b.subarray(1, 4).toString(), 'PNG', i.src); assert.equal(b.readUInt32BE(16), parseInt(i.sizes), i.src + ' is the size it claims'); }
    const html = read('../index.html');
    assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/); assert.match(html, /rel="apple-touch-icon"/); assert.match(html, /name="theme-color"/);
    assert.match(html, /data-install-app hidden/, 'a one-click install button on the landing page, hidden until it can work');
    assert.ok(fs.existsSync(new URL('../public/offline.html', import.meta.url)));
});
test('the service worker never touches the API, other sites or anything but plain page loads', () => {
    const sw = read('../public/sw.js');
    assert.match(sw, /pathname\.startsWith\('\/api\/'\)\) return/);
    assert.match(sw, /url\.origin !== self\.location\.origin/);
    assert.match(sw, /req\.method !== 'GET'/);
    assert.doesNotMatch(sw, /cache\.put|cache\.add\(/, 'no responses from the server are stored');
    assert.match(read('../public/_headers'), /\/sw\.js\r?\n\s+Cache-Control: no-cache/);
});
test('the app starts install handling and shows the button in the signed-in menu too', () => {
    const app = read('../index.tsx');
    assert.match(app, /initInstall\(\(m\) => showToast\(m\)\)/);
    assert.equal((app.match(/data-install-app hidden/g) || []).length, 2);
});
