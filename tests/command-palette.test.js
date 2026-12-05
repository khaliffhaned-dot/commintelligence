import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
// Tests load view modules by transpiling them with esbuild and importing the result as a data: URL, which cannot resolve relative
// imports. escapeModule() rewrites an `import { escapeHtml as esc } from './escape'` line to an inline copy of the same function,
// shared by all such tests. (esbuild's transform() has no bundle option; build() would need entry points on disk.)
export const escapeModule = (src) => src.replace(
    /^import\s*\{[^}]*\}\s*from\s*['"](?:\.\.?\/)+escape['"];?\s*$/m,
    'const escapeHtml = (s) => String(s ?? \'\').replace(/[&<>"\']/g, (c) => ({ \'&\': \'&amp;\', \'<\': \'&lt;\', \'>\': \'&gt;\', \'"\': \'&quot;\', "\'": \'&#39;\' }[c]));');
const items = [{ label: 'Claim Check', group: 'Go to' }, { label: 'Client Coverage', group: 'Go to' }, { label: 'Switch to Citaglobal', group: 'Clients' }, { label: 'Sector Analysis', group: 'Go to' }, { label: 'Toggle light or dark theme', group: 'Actions' }];
test('ranking: starts-with first, then word starts, then contains; no query keeps order; nothing found drops everything', () => {
    assert.deepEqual(rankCommands(items, '').map((x) => x.label), items.map((x) => x.label));
    assert.equal(rankCommands(items, 'cl')[0].label, 'Claim Check');
    assert.equal(rankCommands(items, 'cita')[0].label, 'Switch to Citaglobal', 'a word inside a label');
    assert.equal(rankCommands(items, 'sec')[0].label, 'Sector Analysis');
    assert.equal(rankCommands(items, 'clients')[0].label, 'Switch to Citaglobal', 'the group name matches too');
    assert.deepEqual(rankCommands(items, 'zzz'), []);
});
test('the palette is wired in: Ctrl K, a visible Search button, listbox roles, and commands read from the menu', () => {
    const app = read('../index.tsx'), pal = read('../command-palette.ts');
    assert.match(app, /initCommandPalette\(\(\) =>/); assert.match(app, /data-open-palette/);
    assert.match(pal, /ctrlKey \|\| e\.metaKey/); assert.match(pal, /role="dialog" aria-modal="true"/); assert.match(pal, /role="option"/); assert.match(pal, /aria-activedescendant/);
});
