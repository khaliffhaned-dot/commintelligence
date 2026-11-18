// Writes the Markdown versions of the public pages that agents can request with "Accept: text/markdown".
// Sources are the HTML files themselves, so the two cannot drift. Run by `npm run build`; the output (public/md/) is committed
// so the site does not depend on how the host runs its build, and a test fails if the committed files are out of date.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { htmlToMarkdown, pageTitle } from './html-to-markdown.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ORIGIN = 'https://peranti.app';

/** [source HTML, output name, canonical path] */
export const PAGES = [
    ['index.html', 'index.md', '/'],
    ['public/privacy.html', 'privacy.md', '/privacy'],
    ['public/terms.html', 'terms.md', '/terms'],
];

export function renderPage(file, canonicalPath) {
    const html = fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
    // Page-specific tidying before conversion: the numbered steps and the statistics are layout, not content on their own.
    const prepared = html
        .replace(/<div class="how-step__num">[\s\S]*?<\/div>/g, '')
        .replace(/<div class="stat"><div class="stat__value">([\s\S]*?)<\/div>\s*<div class="stat__label">([\s\S]*?)<\/div>\s*<\/div>/g, '<p><strong>$1</strong> $2</p>');
    let md = htmlToMarkdown(prepared, { baseUrl: ORIGIN + canonicalPath });
    if (!/^# /m.test(md)) md = `# ${pageTitle(html) || 'PRVAIL'}\n\n${md}`;
    return `${md.trimEnd()}\n\n---\nSource: ${ORIGIN}${canonicalPath}\n`;
}

export function buildAll() {
    const outDir = path.join(root, 'public', 'md');
    fs.mkdirSync(outDir, { recursive: true });
    for (const [file, name, canonical] of PAGES) fs.writeFileSync(path.join(outDir, name), renderPage(file, canonical));
    return PAGES.map(([, name]) => name);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    console.log('markdown written:', buildAll().join(', '));
}
