import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

test('a trial, invite, reset, verify or sign-in link opens its screen straight away, once, without a click on Sign in', () => {
    const app = read('../index.tsx');
    assert.match(app, /!emailLinkOpened && \/\[\?&\]\(trial\|invite\|reset\|verify\|magic\)=\/\.test\(location\.search\)/);
    assert.match(app, /emailLinkOpened = true;/);
    assert.match(app, /querySelector<HTMLElement>\('\[data-launch\]'\)\?\.click\(\)/);
});

test('third-party libraries are not in the landing page: app-libs.ts loads them asynchronously when the app is opened, and a dead CDN cannot hang it', () => {
    const html = read('../index.html');
    for (const host of ['unpkg.com', 'cdnjs.cloudflare.com', 'cdn.jsdelivr.net']) assert.ok(!html.includes(host), host + ' is not in the page');
    assert.ok(html.includes('<script type="module" src="index.tsx"></script>'));
    const libs = read('../app-libs.ts');
    for (const u of ['leaflet.css', 'leaflet.js', 'html2canvas.min.js', 'jspdf.umd.min.js', 'npm/apexcharts']) assert.ok(libs.includes(u), u);
    assert.ok(libs.includes('el.async = true'));
    assert.ok(libs.includes('el.onerror = () => resolve()'), 'a blocked CDN does not stop the app');
    assert.ok(libs.includes('Promise.race'), 'and the wait has a limit');
    const app = read('../index.tsx'); assert.ok(app.indexOf('const libs = loadAppLibs();') > 0 && app.indexOf('await libs;') > app.indexOf('const libs = loadAppLibs();'));
});
