import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CLIENT_INDUSTRIES, INDUSTRY_GROUPS } from '../functions/_lib/industries.js';
import { SECTORS } from '../functions/_lib/intel.js';
import { logoServiceUrl, parseDetection } from '../functions/_lib/site.js';

const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('client industries: grouped, no duplicates, and every older sector is still a valid choice', () => {
    assert.equal(new Set(CLIENT_INDUSTRIES).size, CLIENT_INDUSTRIES.length);
    for (const s of SECTORS) assert.ok(CLIENT_INDUSTRIES.includes(s), `${s} stays valid`);
    for (const s of ['Politics & Political Parties', 'Sports', 'Oil & Gas', 'Islamic Finance', 'Government-Linked Companies (GLC)', 'Public Figure & Personal Brand']) assert.ok(CLIENT_INDUSTRIES.includes(s), s);
    assert.ok(INDUSTRY_GROUPS.length >= 6);
});

test('the app keeps the same grouped list as the server, shown with group headings', () => {
    for (const [group, list] of INDUSTRY_GROUPS) {
        assert.ok(app.includes(`['${group}', [${list.map((x) => `'${x}'`).join(', ')}]]`), `index.tsx has the "${group}" group exactly`);
    }
    assert.ok(app.includes('<optgroup label='));
});

test('detection suggests from the full client list, so a specific industry like Oil & Gas is kept', () => {
    assert.equal(parseDetection({ sector: 'Oil & Gas', confidence: 80 }).sector, 'Oil & Gas');
    assert.equal(parseDetection({ sector: 'Made up', confidence: 80 }).sector, null);
});

test('logo fallback: a favicon service is asked for the domain only, and a bad address gives nothing', () => {
    assert.equal(logoServiceUrl('https://www.petronas.com/en/about?x=1'), 'https://www.google.com/s2/favicons?sz=128&domain=www.petronas.com');
    assert.equal(logoServiceUrl('not a url'), '');
});

test('Add Client: a fuller form with market and competitors, an initials logo when none is found, and a layout that is not squeezed', () => {
    for (const id of ['add-client-state-input', 'add-client-competitors-input', 'add-client-logo-note']) assert.ok(html.includes(`id="${id}"`), id);
    assert.match(app, /appState\.modalLogoDataUrl \|\| initialsLogo\(name\)/);
    assert.match(app, /function initialsLogo\(name: string\)/);
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    assert.match(css, /\.modal-overlay > \.modal \{ align-items: stretch; \}/);
    assert.match(css, /html\[data-theme="dark"\].*\.modal-overlay > \.modal \{ background:/);
});
