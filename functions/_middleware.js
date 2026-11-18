import { MARKDOWN_FOR, estimateTokens, prefersMarkdown } from './_lib/negotiate.js';

// Markdown for Agents. Only the public pages listed in public/_routes.json reach this function; everything else is served as static
// files without invoking it. A request with "Accept: text/markdown" gets the page as Markdown; every other request gets the HTML
// page exactly as before. Both answers say "Vary: Accept" so caches keep the two apart.
export async function onRequest({ request, env, next }) {
    const url = new URL(request.url);
    const mdPath = MARKDOWN_FOR[url.pathname];
    if (!mdPath || (request.method !== 'GET' && request.method !== 'HEAD')) return next();

    if (!prefersMarkdown(request.headers.get('Accept'))) {
        const res = await next();
        const out = new Response(res.body, res);
        out.headers.append('Vary', 'Accept');
        return out;
    }

    const asset = await env.ASSETS.fetch(new URL(mdPath, url));
    if (!asset.ok) return next(); // no Markdown file: fall back to the HTML page
    const text = await asset.text();
    return new Response(request.method === 'HEAD' ? null : text, {
        status: 200,
        headers: {
            'Content-Type': 'text/markdown; charset=utf-8',
            'Vary': 'Accept',
            'Cache-Control': 'public, max-age=3600',
            'X-Content-Type-Options': 'nosniff',
            'x-markdown-tokens': String(estimateTokens(text)),
            'Content-Signal': 'ai-train=no, search=yes, ai-input=yes',
        },
    });
}
