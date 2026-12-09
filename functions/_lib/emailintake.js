// Email intake: Google Alerts, press-release lists, newsletters and clippings sent to an address the app owns become coverage the moment they arrive.
// Only headlines and links are kept (never the body of the email), only from allowed senders, and only those that mention a watched term.
// Pure functions here; the Worker that receives the mail is cron-worker/src/email.js.

const MAX_LINKS = 60;
const SKIP = /unsubscribe|manage (your )?(alerts|preferences|subscription)|view (this )?(email )?in (your )?browser|privacy|terms of|settings|feedback|facebook\.com|twitter\.com|linkedin\.com\/(feed|company)/i;
const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
const plain = (html) => decode(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/** Google wraps links as google.com/url?...&url=<real>. Returns the real address, or the address unchanged. */
export function unwrapUrl(u) {
    try {
        const x = new URL(decode(u));
        if (/(^|\.)google\.[a-z.]+$/.test(x.hostname) && x.pathname === '/url') { const r = x.searchParams.get('url') || x.searchParams.get('q'); if (r && /^https?:\/\//i.test(r)) return r; }
        return x.href;
    } catch { return ''; }
}

/** The outlet name for a link: its host without www. */
export const outletOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'Email'; } };

/** The headline links in an email: [{ title, url }]. Links to the sender's own pages, unsubscribe links and very short labels are dropped. */
export function linksFrom({ html, text, base = '', sameHost = '' }) {
    const out = [], seen = new Set();
    const add = (title, href) => {
        let abs = href; if (base) { try { abs = new URL(decode(href), base).href; } catch { return; } }
        const url = unwrapUrl(abs); const t = plain(title);
        if (sameHost) { try { if (new URL(url).host !== sameHost) return; } catch { return; } }
        if (!url || !/^https?:\/\//i.test(url) || t.length < 20 || (sameHost && t.split(' ').length < 4) || t.length > 300 || SKIP.test(t) || SKIP.test(url) || seen.has(url)) return;
        try { if (/(^|\.)google\.[a-z.]+$/.test(new URL(url).hostname)) return; } catch { return; }
        seen.add(url); out.push({ title: t, url });
    };
    if (html) for (const m of String(html).matchAll(/<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) { add(m[2], m[1]); if (out.length >= MAX_LINKS) break; }
    else if (text) {
        const lines = String(text).split(/\r?\n/);
        lines.forEach((ln, i) => { const m = ln.match(/(https?:\/\/\S+)/); if (m && out.length < MAX_LINKS) add(lines.slice(Math.max(0, i - 2), i).join(' ').trim() || ln.replace(m[1], ''), m[1].replace(/[>)\].,]+$/, '')); });
    }
    return out;
}

/** Is this sender on the allow-list? The list holds addresses or domains, comma separated. With no list set, the default is Google Alerts only. */
export function senderAllowed(from, env) {
    const allow = String((env && env.EMAIL_ALLOWED_SENDERS) || 'googlealerts-noreply@google.com').toLowerCase().split(',').map((s) => s.trim().replace(/^@/, '')).filter(Boolean);
    const f = String(from || '').toLowerCase().trim();
    return allow.some((a) => f === a || f.endsWith('@' + a) || f.endsWith('.' + a));
}

/** The articles to store from one email: links whose headline, or the email's subject, mentions a watched term. */
export function articlesFromEmail({ subject, html, text, date }, terms, now = Math.floor(Date.now() / 1000)) {
    const subj = String(subject || '').toLowerCase();
    const published = date ? Math.floor(new Date(date).getTime() / 1000) || now : now;
    return linksFrom({ html, text })
        .filter((l) => terms.some((t) => l.title.toLowerCase().includes(t) || subj.includes(t)))
        .map((l) => ({ title: l.title, url: l.url, source: outletOf(l.url), publishedAt: Math.min(published, now), feed: 'email' }));
}
