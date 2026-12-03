// The landing page's news strip: the latest real headlines from Malaysian outlets, sliding past under the header.
//
// "Real" is enforced end to end. The items come from /api/public/ticker, which returns only stored articles with a link to the original,
// newest first, from the last 24 hours. This file adds nothing, pads nothing and falls back to nothing: when the request fails or the
// list is empty the strip stays hidden, because a news strip that shows filler is worse than none. Each headline is a link to the outlet's
// own article, opening in a new tab, with the outlet's own mark (served by this site, so no third party learns who visited) and how long
// ago it was published. The strip says "Live" only while its newest story is under 90 minutes old; after that it says "Latest", so the
// word is never a claim the data does not support.
//
// Motion is optional by design: there is a Pause button, it pauses under the pointer or keyboard focus, and for anyone who has asked their
// system for less motion it does not move at all and can be scrolled by hand instead.

/** A headline as text: numeric and common named entities (such as &#8217;) turned into the characters they stand for. Some feeds arrive double-encoded. */
function plain(v: unknown): string {
    const named: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…' };
    let t = String(v);
    for (let pass = 0; pass < 2; pass++) t = t.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
        const k = e.toLowerCase();
        if (k[0] === '#') { const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
        return named[k] ?? m;
    });
    return t.trim();
}

export interface TickerItem { title: string; source: string; url: string; publishedAt: number }

export const LIVE_WITHIN_SECONDS = 90 * 60;
export const REFRESH_MS = 5 * 60 * 1000;
export const SECONDS_PER_ITEM = 14; // about 35 pixels a second: slow enough to read a headline as it passes

/** "5 min ago", "2 h ago", "yesterday": short, because it sits beside a headline. */
export function agoText(publishedAt: number, now: number): string {
    const s = Math.max(0, now - publishedAt);
    if (s < 90) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    return 'yesterday';
}

/** "Live" only when the newest story is recent enough to deserve the word. */
export function strapLabel(items: TickerItem[], now: number): { word: 'Live' | 'Latest'; detail: string } {
    const newest = Math.max(...items.map((i) => i.publishedAt));
    return { word: now - newest <= LIVE_WITHIN_SECONDS ? 'Live' : 'Latest', detail: `newest ${agoText(newest, now)}` };
}

/** Keeps what is safe to show: a web link, a headline and an outlet name. Anything else is dropped, never repaired. */
export function cleanItems(raw: unknown): TickerItem[] {
    if (!Array.isArray(raw)) return [];
    const out: TickerItem[] = [];
    for (const r of raw as any[]) {
        let url = '';
        try { const u = new URL(String(r && r.url)); if (u.protocol === 'https:' || u.protocol === 'http:') url = u.href; } catch { /* not a link */ }
        const title = plain((r && r.title) || ''), source = plain((r && r.source) || ''), at = Number(r && r.publishedAt);
        if (url && title && source && Number.isFinite(at) && at > 0) out.push({ title, source, url, publishedAt: at });
    }
    return out;
}

function itemNode(doc: Document, it: TickerItem, now: number, hidden: boolean): HTMLElement {
    const li = doc.createElement('li');
    li.className = 'news-strap__item';
    const a = doc.createElement('a');
    a.href = it.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.title = `${it.title} — ${it.source}`;
    if (hidden) { a.tabIndex = -1; li.classList.add('is-copy'); } // the second copy only exists to make the loop seamless
    let host = '';
    try { host = new URL(it.url).hostname; } catch { /* no host */ }
    const name = doc.createElement('span');
    name.className = 'news-strap__src'; name.textContent = it.source;
    if (host) {
        const img = doc.createElement('img');
        img.className = 'news-strap__logo'; img.alt = ''; img.width = 18; img.height = 18; img.decoding = 'async';
        img.src = '/api/public/outlet-icon?host=' + encodeURIComponent(host);
        // an outlet with no usable mark keeps its name; one with a mark loses the name, because the mark says it
        img.addEventListener('error', () => img.remove(), { once: true });
        img.addEventListener('load', () => { name.classList.add('is-visually-hidden'); }, { once: true });
        a.append(img);
    }
    const title = doc.createElement('span'); title.className = 'news-strap__title'; title.textContent = it.title;
    const time = doc.createElement('time'); time.className = 'news-strap__ago'; time.dateTime = new Date(it.publishedAt * 1000).toISOString(); time.textContent = agoText(it.publishedAt, now);
    a.append(name, title, time);
    li.append(a);
    return li;
}

/** Fills the strip, or hides it when there is nothing real to show. */
export function renderStrap(root: ParentNode, items: TickerItem[], now: number): boolean {
    const strap = root.querySelector<HTMLElement>('#news-strap');
    const track = root.querySelector<HTMLElement>('#news-strap-track');
    if (!strap || !track) return false;
    if (!items.length) { strap.hidden = true; strap.classList.add('is-empty'); return false; }
    const doc = strap.ownerDocument;
    track.replaceChildren(...items.map((i) => itemNode(doc, i, now, false)), ...items.map((i) => itemNode(doc, i, now, true)));
    track.style.setProperty('--strap-dur', `${Math.max(70, items.length * SECONDS_PER_ITEM)}s`);
    const label = strapLabel(items, now);
    const word = strap.querySelector('.news-strap__live'), detail = strap.querySelector('.news-strap__time');
    if (word) word.textContent = label.word;
    if (detail) detail.textContent = label.detail;
    strap.classList.toggle('is-live', label.word === 'Live');
    strap.hidden = false;
    strap.classList.remove('is-empty');
    return true;
}

export async function loadStrap(root: ParentNode, fetchFn: typeof fetch = fetch, now: () => number = () => Math.floor(Date.now() / 1000)): Promise<boolean> {
    try {
        const res = await fetchFn('/api/public/ticker', { credentials: 'omit' });
        if (!res.ok) return renderStrap(root, [], now());
        const body: any = await res.json();
        return renderStrap(root, cleanItems(body && body.items), now());
    } catch {
        return renderStrap(root, [], now());
    }
}

export function initNewsTicker(root: ParentNode = document): void {
    const strap = root.querySelector<HTMLElement>('#news-strap');
    if (!strap) return;
    const pause = strap.querySelector<HTMLButtonElement>('.news-strap__pause');
    pause?.addEventListener('click', () => {
        const on = strap.classList.toggle('is-paused');
        pause.setAttribute('aria-pressed', String(on));
        pause.textContent = on ? 'Play' : 'Pause';
        pause.setAttribute('aria-label', on ? 'Play the headlines' : 'Pause the headlines');
    });
    void loadStrap(root);
    // The strip moves for ten seconds and then holds still, so it does not compete with the page for attention; Play starts it again.
    setTimeout(() => { if (!strap.classList.contains('is-paused')) pause?.click(); }, 10000);
    // refreshed while the page stays open, and not while the tab is hidden
    setInterval(() => { if (!document.hidden) void loadStrap(root); }, REFRESH_MS);
}
