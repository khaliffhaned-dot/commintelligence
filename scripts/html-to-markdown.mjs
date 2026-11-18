// A small, dependency-free HTML to Markdown converter for this site's own static pages (the home page and the legal pages).
// It keeps headings, paragraphs, lists, links, emphasis and simple tables, and drops everything that is not content for a reader:
// scripts, styles, icons, buttons, navigation, hidden app panels, modal dialogs and in-page jump links.

const SKIP_TAGS = new Set(['script', 'style', 'svg', 'button', 'nav', 'noscript', 'head', 'template', 'form', 'select', 'textarea', 'input']);
const VOID = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'area', 'base', 'col', 'embed', 'source', 'track', 'wbr']);
const BLOCK = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'ul', 'ol', 'li', 'table', 'tr', 'blockquote', 'figure', 'figcaption', 'dl', 'dt', 'dd', 'details', 'summary', 'address']);
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', middot: '·', times: '×' };

export function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
        if (e[0] === '#') {
            const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
        }
        return NAMED[e.toLowerCase()] ?? m;
    });
}

const attr = (attrs, name) => {
    const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs);
    return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : null;
};

/** True for elements that are not page content: hidden panels and modal dialogs. */
function isHiddenByAttrs(attrs) {
    const id = attr(attrs, 'id') || '';
    const cls = ` ${attr(attrs, 'class') || ''} `;
    return id === 'app-container' || cls.includes(' hidden ') || cls.includes('modal-overlay') || /(^|\s)aria-hidden\s*=\s*"true"/i.test(attrs) || /(^|\s)hidden(\s|$)/.test(attrs);
}

function absolute(href, baseUrl) {
    try { return new URL(href, baseUrl).href; } catch { return null; }
}

/**
 * @param {string} html
 * @param {{ baseUrl?: string }} [opts]  base for relative links, e.g. https://peranti.app/
 * @returns {string} Markdown ending with a newline
 */
export function htmlToMarkdown(html, { baseUrl = 'https://peranti.app/' } = {}) {
    const body = (/<body[^>]*>([\s\S]*)<\/body>/i.exec(html) || [null, html])[1];
    const tokens = body.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>|([^<]+)/g);

    const blocks = [];
    let inline = '';
    let heading = null;                 // 1-6 while inside a heading
    const lists = [];                   // { ordered, n }
    let liOpen = null;                  // prefix for the current list item
    let skip = null;                    // { tag, depth } while inside a skipped subtree
    const marks = [];                   // open inline marks: { tag, start, href? }
    let row = null;                     // current table row: cells
    let tableHasHeader = false, tableRows = 0;

    const flush = () => {
        let text = inline.replace(/[ \t\r\n ]+/g, ' ').trim();
        inline = '';
        if (!text) { liOpen = null; return; }
        if (heading) text = '#'.repeat(heading) + ' ' + text;
        else if (liOpen) text = '  '.repeat(Math.max(0, lists.length - 1)) + liOpen + text;
        blocks.push(text);
        liOpen = null;
    };
    const closeMark = (tag) => {
        for (let i = marks.length - 1; i >= 0; i--) {
            if (marks[i].tag !== tag) continue;
            const m = marks.splice(i, 1)[0];
            const text = inline.slice(m.start);
            const inner = text.replace(/\s+/g, ' ').trim();
            const lead = text.match(/^\s*/)[0] ? ' ' : '', trail = /\s$/.test(text) && inner ? ' ' : '';
            let out = text;
            if (inner) {
                if (m.href) out = `${lead}[${inner}](${m.href})${trail}`;
                else if (tag === 'strong' || tag === 'b') out = `${lead}**${inner}**${trail}`;
                else if (tag === 'em' || tag === 'i') out = `${lead}*${inner}*${trail}`;
                else if (tag === 'code') out = `${lead}\`${inner}\`${trail}`;
            }
            inline = inline.slice(0, m.start) + out;
            return;
        }
    };

    for (const m of tokens) {
        const [whole, closing, rawTag, attrs = '', text] = m;
        if (text !== undefined) { if (!skip) inline += decodeEntities(text); continue; }
        if (!rawTag) continue; // comment
        const tag = rawTag.toLowerCase();
        const isClose = closing === '/';
        const selfClosing = VOID.has(tag) || /\/\s*$/.test(attrs);

        if (skip) {
            if (!selfClosing && tag === skip.tag) { skip.depth += isClose ? -1 : 1; if (skip.depth === 0) skip = null; }
            continue;
        }
        if (!isClose && !selfClosing) {
            const jumpLink = tag === 'a' && (attr(attrs, 'href') || '').startsWith('#');
            if (SKIP_TAGS.has(tag) || isHiddenByAttrs(attrs) || jumpLink) { skip = { tag, depth: 1 }; continue; }
        }

        if (tag === 'br') { inline += ' '; continue; }
        if (tag === 'hr') { flush(); continue; }
        if (tag === 'img') { const alt = attr(attrs, 'alt'); if (alt) inline += alt; continue; }

        if (/^h[1-6]$/.test(tag)) {
            if (isClose) { flush(); heading = null; } else { flush(); heading = Number(tag[1]); }
            continue;
        }
        if (tag === 'ul' || tag === 'ol') {
            flush();
            if (isClose) lists.pop(); else lists.push({ ordered: tag === 'ol', n: 0 });
            continue;
        }
        if (tag === 'li') {
            flush();
            if (!isClose) { const l = lists[lists.length - 1]; if (l) { l.n++; liOpen = l.ordered ? `${l.n}. ` : '- '; } else liOpen = '- '; }
            continue;
        }
        if (tag === 'a' || tag === 'strong' || tag === 'b' || tag === 'em' || tag === 'i' || tag === 'code') {
            if (isClose) closeMark(tag);
            else {
                const href = tag === 'a' ? absolute(attr(attrs, 'href') || '', baseUrl) : null;
                marks.push({ tag, start: inline.length, href: tag === 'a' && href && /^https?:/.test(href) ? href : null });
            }
            continue;
        }
        if (tag === 'table') { flush(); if (!isClose) { tableHasHeader = false; tableRows = 0; } continue; }
        if (tag === 'tr') {
            if (isClose) {
                if (row && row.length) {
                    blocks.push('| ' + row.join(' | ') + ' |');
                    tableRows++;
                    if (tableRows === 1 && tableHasHeader) blocks.push('| ' + row.map(() => '---').join(' | ') + ' |');
                }
                row = null;
            } else { flush(); row = []; }
            continue;
        }
        if (tag === 'th' || tag === 'td') {
            if (!isClose) { inline = ''; if (tag === 'th') tableHasHeader = true; }
            else if (row) { row.push(inline.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|')); inline = ''; }
            continue;
        }
        if (BLOCK.has(tag)) { flush(); continue; }
        // any other inline element (span, small, label...) just passes its text through
    }
    flush();

    // Table rows should stay together; everything else is separated by a blank line.
    let out = '';
    for (let i = 0; i < blocks.length; i++) {
        const prev = blocks[i - 1];
        const together = prev && (prev.startsWith('|') && blocks[i].startsWith('|')) || (prev && /^\s*(- |\d+\. )/.test(prev) && /^\s*(- |\d+\. )/.test(blocks[i]));
        out += (i === 0 ? '' : together ? '\n' : '\n\n') + blocks[i];
    }
    return out.trim() + '\n';
}

/** The page title, for a page that has no top-level heading of its own. */
export function pageTitle(html) {
    const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    return m ? decodeEntities(m[1]).replace(/\s+/g, ' ').trim() : '';
}
