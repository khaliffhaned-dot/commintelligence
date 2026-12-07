// Renders docs/SOURCE-PROVENANCE.md to a grant-ready PDF (docs/SOURCE-PROVENANCE.pdf) using headless Chromium.
//   node scripts/render-provenance-pdf.mjs
// The markdown is converted with a small renderer covering exactly the constructs the document uses: headings, tables,
// bullet and numbered lists, bold/italic/inline-code, and paragraphs. The logo is inlined so the PDF is self-contained.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const md = fs.readFileSync(path.join(root, 'docs/SOURCE-PROVENANCE.md'), 'utf8');
const logo = fs.readFileSync(path.join(root, 'public/logo.png')).toString('base64');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s) => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');

const lines = md.split(/\r?\n/);
const out = [];
let i = 0;
while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (line.startsWith('|')) {
        const rows = [];
        while (i < lines.length && lines[i].startsWith('|')) { rows.push(lines[i]); i++; }
        const cells = (r) => r.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
        const head = cells(rows[0]);
        const body = rows.slice(2).map(cells);
        out.push('<table><thead><tr>' + head.map((h) => `<th>${inline(h)}</th>`).join('') + '</tr></thead><tbody>'
            + body.map((r) => '<tr>' + r.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table>');
        continue;
    }
    if (/^#{1,3} /.test(line)) {
        const level = line.match(/^#+/)[0].length;
        out.push(`<h${level}>${inline(line.replace(/^#+ /, ''))}</h${level}>`);
        i++; continue;
    }
    if (/^- /.test(line)) {
        const items = [];
        while (i < lines.length && /^- /.test(lines[i])) { items.push(lines[i].slice(2)); i++; }
        out.push('<ul>' + items.map((t) => `<li>${inline(t)}</li>`).join('') + '</ul>');
        continue;
    }
    if (/^\d+\. /.test(line)) {
        const items = [];
        while (i < lines.length && /^\d+\. /.test(lines[i])) {
            let t = lines[i].replace(/^\d+\. /, ''); i++;
            while (i < lines.length && lines[i].trim() && !/^\d+\. /.test(lines[i]) && !/^[-|#]/.test(lines[i])) { t += ' ' + lines[i].trim(); i++; }
            items.push(t);
        }
        out.push('<ol>' + items.map((t) => `<li>${inline(t)}</li>`).join('') + '</ol>');
        continue;
    }
    let p = line.trim(); i++;
    while (i < lines.length && lines[i].trim() && !/^[-|#]/.test(lines[i]) && !/^\d+\. /.test(lines[i])) { p += ' ' + lines[i].trim(); i++; }
    out.push(`<p>${inline(p)}</p>`);
}

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  @page { size: A4 landscape; margin: 14mm 12mm; }
  * { box-sizing: border-box; }
  body { font: 10px/1.5 "Segoe UI", system-ui, sans-serif; color: #0e1a1f; margin: 0; }
  .masthead { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #0F766E; padding-bottom: 8px; margin-bottom: 12px; }
  .masthead img { height: 34px; width: auto; }
  .masthead h1 { font-size: 17px; margin: 0; letter-spacing: -0.01em; }
  .masthead .sub { font-size: 9px; color: #43545a; margin-top: 2px; }
  h2 { font-size: 12px; color: #0F766E; margin: 14px 0 6px; }
  h3 { font-size: 10.5px; margin: 10px 0 4px; }
  p { margin: 0 0 7px; }
  ul, ol { margin: 0 0 8px; padding-left: 16px; }
  li { margin-bottom: 3px; }
  code { font: 8.5px/1.4 Consolas, monospace; background: #eef3f2; border-radius: 3px; padding: 0 3px; }
  table { width: 100%; border-collapse: collapse; margin: 6px 0 10px; font-size: 8px; line-height: 1.4; }
  th { background: #0F766E; color: #fff; text-align: left; padding: 4px 5px; font-size: 8px; }
  td { border: 1px solid #d5dedb; padding: 4px 5px; vertical-align: top; }
  tbody tr:nth-child(even) td { background: #f4f8f7; }
  .foot { margin-top: 12px; border-top: 1px solid #d5dedb; padding-top: 6px; font-size: 8px; color: #43545a; }
</style></head><body>
  <div class="masthead"><img src="data:image/png;base64,${logo}" alt="PRVAiL">
    <div><h1>Source provenance</h1><div class="sub">PRVAiL · communications intelligence for Malaysia · prepared for grant review and legal clearance · 7 December 2026</div></div>
  </div>
  ${out.join('\n')}
  <div class="foot">This document describes channels and intent; it is not a compliance certification. Counsel confirms the licences. Generated from docs/SOURCE-PROVENANCE.md.</div>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1123, height: 794 } }); // A4 landscape at 96dpi
await page.setContent(html, { waitUntil: 'load' });
await page.screenshot({ path: path.join(root, 'docs/SOURCE-PROVENANCE-preview.png'), fullPage: true });
await page.pdf({ path: path.join(root, 'docs/SOURCE-PROVENANCE.pdf'), format: 'A4', landscape: true, printBackground: true, margin: { top: '14mm', bottom: '14mm', left: '12mm', right: '12mm' } });
await browser.close();
console.log('docs/SOURCE-PROVENANCE.pdf written');
