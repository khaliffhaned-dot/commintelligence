import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const { rankCommands } = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../command-palette.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));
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
