import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const B = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../bottom-tabs.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));

test('four daily destinations and a More button; a view outside them highlights More', () => {
    assert.deepEqual(B.TABS.map((t) => t.label), ['Dashboard', 'Monitor', 'Verify', 'Ask PRVAiL']);
    assert.equal(B.tabFor('signal-feed-view'), 'signal-feed-view');
    assert.equal(B.tabFor('measure-objectives-view'), null, 'Measure is under More');
    assert.equal(B.tabFor(null), null);
});

test('the bar only forwards to what exists, clears the home indicator, and the strip shows on the dashboard only', () => {
    const src = read('../bottom-tabs.ts'), css = read('../index.css');
    assert.match(src, /getElementById\('nav-toggle'\)\?\.click\(\)/, 'More opens the same drawer as the header button');
    assert.match(src, /strip\.hidden = visible\?\.id !== 'dashboard-overview-view'/);
    assert.match(css, /padding: 0\.25rem 0\.25rem calc\(0\.25rem \+ env\(safe-area-inset-bottom\)\)/, 'clears the home indicator');
    assert.match(css, /\.bottom-tabs, \.mobile-strip \{ display: none; \}/, 'not on a wide screen');
    assert.match(read('../index.tsx'), /initBottomTabs\(\(view\) => switchView\(view\)\)/);
});
