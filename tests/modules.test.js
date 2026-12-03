import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const M = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../modules.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));
const app = read('../index.tsx');

test('every module names real screens of the app, each screen is in at most one module, and each module has two or more tabs', () => {
    const seen = new Set();
    for (const m of M.MODULES) {
        assert.ok(m.tabs.length >= 2 || m.name === 'Today', m.name); // Today is one screen on purpose (Morning Attention); every other module groups two or more
        for (const t of m.tabs) {
            assert.ok(app.includes(`data-view="${t.view}"`), `${t.view} is a screen in the menu`);
            assert.ok(app.includes(`id="${t.view}"`), `${t.view} has a container`);
            assert.ok(!seen.has(t.view), `${t.view} appears once`);
            seen.add(t.view);
        }
    }
});

test('moduleOf finds the module of a screen, and a screen that stands alone has none', () => {
    assert.equal(M.moduleOf('signal-clippings-view').name, 'Feed & Clippings');
    assert.equal(M.moduleOf('measure-indicators-view').name, 'Objectives & Impact');
    assert.equal(M.moduleOf('engage-newsroom-view'), undefined);
    assert.equal(M.moduleOf('dashboard-overview-view'), undefined);
});

test('the app wires modules in: a tab bar in the main area, an event after each screen change, and the header title keeps the screen\'s own name', () => {
    assert.ok(app.includes("import { initModules } from './modules';") && app.includes('initModules(document);'));
    assert.ok(app.includes('<div id="module-tabs" class="module-tabs" role="tablist" hidden></div>'));
    assert.ok(app.includes("import { ModuleTabs } from './src/ui/ModuleTabs';") && app.includes('<ModuleTabs initialView={getActiveView()} />'));
    assert.ok(app.includes("new CustomEvent('prvail:view'"));
    assert.ok(app.includes('dataset.title || navItem.textContent'));
});
