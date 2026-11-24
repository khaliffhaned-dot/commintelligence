import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tail = css.slice(css.lastIndexOf('/* Wordmark V: teal at high contrast'));
test('the wordmark V is teal in both themes, pulses slowly, and holds still under reduced motion', () => {
    assert.ok(tail.includes('body .sidebar .sidebar__title-v, body .sidebar__title-v, body .landing-logo .wm-v, body .wm-v {\n    color: var(--brand-teal);'));
    assert.match(tail, /animation: wm-v-pulse 3\.8s ease-in-out infinite/, 'slow: one pulse every 3.8 seconds');
    assert.match(tail, /@keyframes wm-v-pulse/);
    assert.match(tail, /@media \(prefers-reduced-motion: reduce\) \{[^}]*animation: none/);
    assert.match(css, /:root \{ --brand-teal: #0F766E; \}/);
    assert.match(css, /body\.dark \{ --brand-teal: #2DD4BF; \}/);
});
