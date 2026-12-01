// An outlet shown as its own logo, wherever the app names a news outlet.
//
// The mark is served by this site (/api/public/outlet-icon?name=...), which fetches it once from the outlet's own pages and keeps it, so
// no third party is told who is reading what. The name is still in the markup: visually hidden while the logo shows (so a screen reader
// still hears "New Straits Times"), and shown in place of the logo for an outlet that has none or whose image fails to load. A tooltip
// carries the name either way.

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** HTML for an outlet: its logo, with its name as the fallback. Empty for an empty name. */
export function outletMark(name: unknown, size = 20): string {
    const n = String(name ?? '').trim().slice(0, 80);
    if (!n) return '';
    return `<span class="outlet" title="${esc(n)}"><img class="outlet__logo" src="/api/public/outlet-icon?name=${encodeURIComponent(n)}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async"><span class="outlet__name">${esc(n)}</span></span>`;
}

/**
 * Once per page: an image that loads turns its outlet into a logo, and one that does not is removed so the name shows. The load and error
 * events do not bubble, so they are caught on the way down (capture), which also covers markup written later by any screen.
 */
export function initOutletMarks(root: Document = document): void {
    root.addEventListener('load', (e) => {
        const t = e.target;
        if (t instanceof HTMLImageElement && t.classList.contains('outlet__logo')) t.closest('.outlet')?.classList.add('has-logo');
    }, true);
    root.addEventListener('error', (e) => {
        const t = e.target;
        if (t instanceof HTMLImageElement && t.classList.contains('outlet__logo')) t.remove();
    }, true);
}
