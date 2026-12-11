// Video and picture previews for a saved link. A link to a video becomes a
// card with a Play button. The player is built only after a tap.
// YouTube uses its no-cookie host and loads lazily. A direct mp4, webm or
// mov file plays in a native player. Other video sites (Facebook, TikTok, X)
// cannot be embedded without their own scripts, so they get a picture card
// with a button to open the video. If a picture fails, a plain placeholder
// shows "Preview not available" and the source name; the box keeps its size.

export type VideoLink = { kind: 'youtube' | 'mp4' | 'card'; embed?: string; id?: string; source: string };

const hostOf = (u: URL): string => u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');

/** Work out what a link is. Returns null for normal web links and bad URLs. */
export function videoFor(raw: string): VideoLink | null {
    let u: URL;
    try { u = new URL(String(raw || '').trim()); } catch { return null; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = hostOf(u), path = u.pathname;
    const yt = host === 'youtu.be' ? path.slice(1).split('/')[0]
        : (host === 'youtube.com' || host.endsWith('.youtube.com'))
            ? (u.searchParams.get('v') || path.match(/^\/(?:shorts|embed|live)\/([^/?#]+)/)?.[1] || '')
            : '';
    if (yt && /^[A-Za-z0-9_-]{6,20}$/.test(yt)) return { kind: 'youtube', id: yt, embed: 'https://www.youtube-nocookie.com/embed/' + yt, source: 'YouTube' };
    if (/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(u.href)) return { kind: 'mp4', embed: u.href, source: host };
    if (host.includes('tiktok')) return { kind: 'card', source: 'TikTok' };
    if (host.includes('facebook.com') || host === 'fb.watch') return { kind: 'card', source: 'Facebook' };
    if (host === 'x.com' || host === 'twitter.com') return { kind: 'card', source: 'X' };
    return null;
}

const sourceName = (raw: string): string => {
    const v = videoFor(raw);
    if (v) return v.source;
    try { return hostOf(new URL(raw)); } catch { return 'Source'; }
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
};

/** Fixed-size placeholder. It holds the layout steady when a picture fails. */
export function previewFallback(source: string): HTMLElement {
    const box = el('div', 'media-preview media-preview--empty');
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', 'Preview not available from ' + source);
    box.append(el('span', 'media-preview__note', 'Preview not available'), el('span', 'media-preview__source', source));
    return box;
}

/** A picture that swaps itself for the plain placeholder if it fails to load. */
export function previewImage(src: string, alt: string, source: string): HTMLImageElement {
    const img = el('img', 'media-preview__img');
    img.src = src; img.alt = alt; img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => { img.replaceWith(previewFallback(source)); }, { once: true });
    return img;
}

const ytThumb = (id: string): string => 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg';

/**
 * Build the preview for one saved link. Video links get a Play card; a tap
 * loads the player in place (never autoplay). Other links get the plain
 * "open the link" line, as before, so a normal article link stays a link.
 */
export function mediaPreview(rawUrl: string, title: string, fallbackSource = ''): HTMLElement {
    const wrap = el('div', 'media-preview-wrap');
    const v = videoFor(rawUrl);
    if (!v) {
        const p = el('p', 'media-preview-link');
        const a = el('a', '', rawUrl);
        a.href = rawUrl; a.target = '_blank'; a.rel = 'noopener noreferrer';
        p.append(a);
        wrap.appendChild(p);
        return wrap;
    }
    const source = fallbackSource || v.source;
    const card = el('div', 'media-preview');
    const play = el('button', 'media-preview__play');
    play.type = 'button';
    play.append(el('span', 'media-preview__play-icon', '▶'), el('span', 'media-preview__play-label', v.kind === 'card' ? 'Open video on ' + v.source : 'Play video'));
    play.addEventListener('click', () => {
        if (v.kind === 'youtube') {
            const f = el('iframe', 'media-preview__frame');
            f.src = (v.embed || '') + '?rel=0';
            f.title = title || 'Video from ' + v.source;
            f.loading = 'lazy';
            f.referrerPolicy = 'strict-origin-when-cross-origin';
            f.setAttribute('allow', 'encrypted-media; fullscreen; picture-in-picture');
            f.allowFullscreen = true;
            f.addEventListener('error', () => { card.replaceChildren(previewFallback(source)); }, { once: true });
            card.replaceChildren(f);
        } else if (v.kind === 'mp4') {
            const vid = el('video', 'media-preview__frame');
            vid.src = v.embed || '';
            vid.controls = true;
            vid.playsInline = true;
            vid.preload = 'metadata';
            vid.addEventListener('error', () => {
                // A load error on the element does not always mean the file is
                // dead (a range request can fail first). Only swap to the
                // placeholder when no data can play at all.
                if (vid.readyState >= 2 || vid.networkState !== 3) return;
                card.replaceChildren(previewFallback(source));
            }, true);
            card.replaceChildren(vid);
            vid.play().catch(() => { /* the user can press play in the player */ });
        } else {
            const a = el('a', 'btn btn-outline media-preview__open', 'Open on ' + v.source);
            a.href = rawUrl; a.target = '_blank'; a.rel = 'noopener noreferrer';
            card.replaceChildren(a);
        }
    });
    if (v.kind === 'youtube' && v.id) card.appendChild(previewImage(ytThumb(v.id), title || 'Video preview', source));
    card.appendChild(play);
    const cap = el('p', 'media-preview__caption text-secondary', (title ? title + ' · ' : '') + source);
    wrap.append(card, cap);
    return wrap;
}

export { sourceName };

/** One delegated listener for pictures built as markup strings (the feed):
 *  a failed picture swaps for the plain placeholder, in the same box size.
 *  Capture phase, because error events do not bubble. */
export function initMediaFallbacks(root: Document = document): void {
    if ((root as any).__prvMediaFallbacks) return;
    (root as any).__prvMediaFallbacks = true;
    root.addEventListener('error', (e: Event) => {
        const t = e.target as HTMLElement | null;
        if (!t || t.tagName !== 'IMG' || !(t as HTMLImageElement).classList.contains('media-fallback-img')) return;
        const box = el('span', 'media-preview media-preview--empty media-preview--thumb');
        box.setAttribute('role', 'img');
        box.setAttribute('aria-label', 'Preview not available');
        box.append(el('span', 'media-preview__note', 'Preview not available'));
        const src = (t as HTMLElement).dataset.fallbackSource || '';
        if (src) box.appendChild(el('span', 'media-preview__source', src));
        t.replaceWith(box);
    }, true);
}
