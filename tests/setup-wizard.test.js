import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tsx = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
const wiz = tsx.slice(tsx.indexOf('function openSetupWizard()'), tsx.indexOf('async function handleEditClient'));

test('guided setup: three steps (client, search names, first coverage), an own-client path and a sample path, built on the Clients screen calls', () => {
    for (const step of ["'Client', 'Search', 'First coverage'", 'stepStart', 'stepClient', 'stepNames', 'stepResult']) assert.ok(wiz.includes(step), step);
    assert.match(wiz, /id="wz-own"><strong>Add my client</);
    assert.match(wiz, /id="wz-sample"><strong>Look around with a sample</);
    assert.match(wiz, /Petronas \(sample\)/);
    assert.match(wiz, /apiFetch\('\/api\/client-detect'/);
    assert.match(wiz, /handleAddClient\(st\.name, st\.industry, null, st\.website, \{ include \}\)/);
    assert.match(wiz, /pullLatestNews\(\)/);
    assert.match(wiz, /verifiedBadge\(\)/, 'the headlines are marked source-linked');
    assert.match(wiz, /escapeHtml\(n\.title\)/, 'headline text is escaped');
    assert.match(wiz, /switchView\('measure-objectives-view'\)/);
});

test('guided setup opens once for a new workspace with no clients, can be reopened, and can be skipped', () => {
    assert.match(tsx, /if \(!appState\.clients\.length && !wizardSeen && \(authState\.role === 'owner' \|\| authState\.role === 'admin'\)\) setTimeout\(openSetupWizard, 600\)/);
    assert.match(tsx, /id="clients-guided-setup"[^>]*>Guided setup<\/button>/, 'reopened from the Clients view');
    assert.match(tsx, /getElementById\('clients-guided-setup'\)\?\.addEventListener\('click', \(\) => openSetupWizard\(\)\)/);
    assert.match(wiz, /id="wz-skip">Not now/);
    assert.match(wiz, /localStorage\.setItem\('prvail\.wizard\.done', '1'\)/);
    assert.match(css, /dialog\.wizard \{ border: 0;/);
});

test('the collapsed sidebar shows the brand mark, not a letter tile', () => {
    assert.match(css, /sidebar-collapsed #app-container \.sidebar__header::before \{ content: "";/);
    assert.match(css, /sidebar-collapsed #app-container \.sidebar__header::before \{[^}]*url\('\/logo\.png/);
});
