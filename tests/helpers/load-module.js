// Loads a TypeScript view module inside a test without a bundler step.
//
// The repo's tests transpile a source file with esbuild and import the result as a data: URL. That works while a module is
// self-contained, but a data: URL cannot resolve relative imports (Node rejects "./escape" from it), and esbuild's transform()
// has no bundle option. So loadTsModule() first rewrites any relative imports the module needs into inline copies of their code.
// Currently that means ./escape — every view module's HTML-escaping helper.

import fs from 'node:fs';
import { transformSync } from 'esbuild';

// The escape.ts one-liner, written out here so tests need no build step. Must stay behaviourally identical to escape.ts, which
// exports the same function under both names — every module imports it as `{ escapeHtml as esc }`, so both have to exist here.
const ESCAPE_INLINE = `const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const esc = escapeHtml;`;

/** Rewrite `import { escapeHtml [as x] } from './escape'` (any relative form) into the inline copy. */
export const inlineEscapeImports = (src) => src.replace(
    /^import\s*\{[^}]*\}\s*from\s*['"](?:\.\.?\/)+escape['"];?\s*$/gm,
    ESCAPE_INLINE);

/** Transpile a .ts file (resolved relative to the test file's import.meta.url) and import it. */
export async function loadTsModule(testMetaUrl, relPath) {
    const source = fs.readFileSync(new URL(relPath, testMetaUrl), 'utf8').replace(/\r\n/g, '\n');
    const code = transformSync(inlineEscapeImports(source), { loader: 'ts', format: 'esm' }).code;
    return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
}
