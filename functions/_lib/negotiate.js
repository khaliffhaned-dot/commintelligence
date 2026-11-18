// Content negotiation for "Markdown for Agents": a request that prefers text/markdown gets a Markdown version of a public page;
// browsers (and anything else) keep getting HTML. The Markdown files are generated from the HTML pages (scripts/build-markdown.mjs).

/** Public page path -> its Markdown file. Both the clean URL and the .html URL are accepted. */
export const MARKDOWN_FOR = {
    '/': '/md/index.md',
    '/index.html': '/md/index.md',
    '/privacy': '/md/privacy.md',
    '/privacy.html': '/md/privacy.md',
    '/terms': '/md/terms.md',
    '/terms.html': '/md/terms.md',
};

/** Parses an Accept header into { 'type/subtype': q }. A missing q is 1; a malformed q counts as 1. */
export function parseAccept(header) {
    const out = {};
    for (const part of String(header || '').split(',')) {
        const [type, ...params] = part.trim().split(';');
        const t = type.trim().toLowerCase();
        if (!t) continue;
        let q = 1;
        for (const p of params) {
            const m = /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(p);
            if (m) { const v = Number(m[1]); q = Number.isFinite(v) ? Math.min(Math.max(v, 0), 1) : 1; }
        }
        if (!(t in out) || q > out[t]) out[t] = q;
    }
    return out;
}

/**
 * True when the client asks for Markdown at least as strongly as HTML. Only an explicit text/markdown counts: a bare wildcard
 * (curl's default, or a browser's trailing star) never switches the format.
 */
export function prefersMarkdown(acceptHeader) {
    const a = parseAccept(acceptHeader);
    const md = a['text/markdown'] ?? 0;
    if (!(md > 0)) return false;
    const html = a['text/html'] ?? a['text/*'] ?? a['*/*'] ?? 0;
    return md >= html;
}

/** Rough token count for the x-markdown-tokens header (about four characters per token). */
export const estimateTokens = (text) => Math.ceil(String(text).length / 4);
