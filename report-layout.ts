// Layout rules for the PDF report, with no browser or PDF library in them so they can be tested on their own.
// Units are PDF points unless a name says otherwise.

export interface Block { height: number; title: string }
export interface Placement { block: number; page: number; y: number; sliceFrom: number; sliceHeight: number }
export interface PageRules { pageHeight: number; top: number; bottom: number; gap: number; minStart?: number }

/**
 * Puts blocks (cards, sections) onto pages in order. A block is kept whole: if it does not fit in what is left of the page it starts a new
 * page. A block taller than a whole page is cut into slices that continue on the next pages: it starts right after the previous block when
 * at least `minStart` (a quarter of a page by default) is left, otherwise on a fresh page. `snap` may shorten a slice so the cut falls
 * between lines of text instead of through one (it returns the height to use, and is never allowed to cut a slice below 60% of the room).
 * Returns where every piece goes and how many pages the body needs (the first body page is page 1; the cover is added by the caller).
 */
export function paginate(blocks: Block[], rules: PageRules, snap?: (block: number, from: number, want: number) => number): { placements: Placement[]; pages: number } {
    const usable = rules.pageHeight - rules.top - rules.bottom;
    if (usable <= 0) throw new Error('The page has no room for content.');
    const minStart = rules.minStart ?? usable * 0.25;
    const placements: Placement[] = [];
    let page = 1, y = rules.top, used = false; // `used`: something already sits on this page
    const newPage = () => { page += 1; y = rules.top; used = false; };
    blocks.forEach((b, i) => {
        const h = Math.max(0, b.height);
        if (h === 0) return;
        if (h <= usable) {
            if (used && y + h > rules.pageHeight - rules.bottom) newPage();
            placements.push({ block: i, page, y, sliceFrom: 0, sliceHeight: h });
            y += h + rules.gap; used = true;
            return;
        }
        // Taller than a page.
        if (used && rules.pageHeight - rules.bottom - y < minStart) newPage();
        let from = 0;
        while (from < h) {
            const room = rules.pageHeight - rules.bottom - y;
            const want = Math.min(room, h - from);
            let slice = want;
            if (snap && want < h - from) slice = Math.min(want, Math.max(want * 0.6, snap(i, from, want)));
            placements.push({ block: i, page, y, sliceFrom: from, sliceHeight: slice });
            from += slice;
            if (from < h) newPage(); else { y += slice + rules.gap; used = true; }
        }
    });
    return { placements, pages: page };
}

/** The contents list: each titled block once, at the page where it begins (page numbers shifted by `offset`, for the cover pages before the body). */
export function contents(blocks: Block[], placements: Placement[], offset = 0): { title: string; page: number }[] {
    const seen = new Set<number>();
    const out: { title: string; page: number }[] = [];
    for (const p of placements) {
        if (seen.has(p.block)) continue;
        seen.add(p.block);
        const title = (blocks[p.block].title || '').trim();
        if (title) out.push({ title, page: p.page + offset });
    }
    return out;
}

/** The date in Malaysia, YYYY-MM-DD. */
export const myDate = (now: Date): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** A short reference to quote when someone asks about a report: PRV-20261120-3FA9C2. `random` is injectable for tests. */
export function reportReference(now: Date, random: () => number = Math.random): string {
    const ymd = myDate(now).replace(/-/g, '');
    const tail = Array.from({ length: 6 }, () => '0123456789ABCDEF'[Math.floor(random() * 16)]).join('');
    return `PRV-${ymd}-${tail}`;
}

/** "20 Nov 2026, 18:42 MYT": the time in Malaysia, said so. */
export function formatStamp(now: Date): string {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now);
    const get = (t: string) => (parts.find((p) => p.type === t) || { value: '' }).value;
    return `${get('day')} ${get('month')} ${get('year')}, ${get('hour')}:${get('minute')} MYT`;
}

/** PRVAIL_Report-name_Client_2026-11-20.pdf, safe on any file system. */
export function reportFileName(reportName: string, client: string | undefined, now: Date): string {
    const clean = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
    const parts = ['PRVAIL', clean(reportName) || 'Report', client ? clean(client) : '', myDate(now)].filter(Boolean);
    return parts.join('_') + '.pdf';
}

export interface Rect { left: number; top: number; width: number; height: number; title: string }

/**
 * Cards that sit side by side on screen, grouped into rows, so a report prints a row as one strip across the page instead of stacking
 * narrow cards one under another with empty space beside each. Two cards share a row when their vertical spans overlap by more than
 * `minOverlap` pixels. Rows come back top to bottom, each row's cards left to right.
 */
export function rowGroups(rects: Rect[], minOverlap = 8): number[][] {
    const order = rects.map((_, i) => i).sort((a, b) => rects[a].top - rects[b].top || rects[a].left - rects[b].left);
    const rows: { idx: number[]; top: number; bottom: number }[] = [];
    for (const i of order) {
        const r = rects[i], bottom = r.top + r.height;
        const row = rows.find((w) => Math.min(w.bottom, bottom) - Math.max(w.top, r.top) > minOverlap);
        if (row) { row.idx.push(i); row.top = Math.min(row.top, r.top); row.bottom = Math.max(row.bottom, bottom); }
        else rows.push({ idx: [i], top: r.top, bottom });
    }
    return rows.sort((a, b) => a.top - b.top).map((w) => w.idx.sort((a, b) => rects[a].left - rects[b].left));
}

/** One rectangle around a row of cards, titled after its cards (for the contents list). */
export function unionRect(rects: Rect[]): Rect {
    const left = Math.min(...rects.map((r) => r.left)), top = Math.min(...rects.map((r) => r.top));
    const right = Math.max(...rects.map((r) => r.left + r.width)), bottom = Math.max(...rects.map((r) => r.top + r.height));
    const titles = rects.map((r) => r.title).filter(Boolean);
    return { left, top, width: right - left, height: bottom - top, title: titles.length > 2 ? `${titles[0]}, ${titles[1]} and more` : titles.join(' and ') };
}

/**
 * Which parts of an element become blocks: its cards, kept whole. A wrapper whose children are all cards (a grid of cards) is opened up one
 * level; anything else that is not a card stays one block. `isCard` and `children` are passed in so this works on any tree.
 */
export function blockNodes<T>(root: T, children: (n: T) => T[], isCard: (n: T) => boolean): T[] {
    const out: T[] = [];
    const walk = (n: T, depth: number) => {
        const kids = children(n);
        if (depth < 2 && kids.length > 1 && kids.every((k) => isCard(k) || children(k).some(isCard))) { kids.forEach((k) => walk(k, depth + 1)); return; }
        out.push(n);
    };
    const top = children(root);
    if (!top.length) return [root];
    top.forEach((k) => walk(k, 0));
    return out;
}

/**
 * Which items go on which sheet, in order, for pages that are written as HTML (the cover and the About page). Each item is kept whole and a sheet is
 * filled until the next item will not fit. An item taller than a whole sheet gets one to itself and is listed in `tooTall`, so the caller can shrink it
 * instead of cutting it. Heights and `usable` are in the same unit.
 */
export function packPages(heights: number[], usable: number): { pages: number[][]; tooTall: number[] } {
    const pages: number[][] = [], tooTall: number[] = [];
    let current: number[] = [], used = 0;
    heights.forEach((h, i) => {
        if (h > usable) tooTall.push(i);
        if (current.length && used + h > usable) { pages.push(current); current = []; used = 0; }
        current.push(i); used += h;
    });
    if (current.length) pages.push(current);
    return { pages: pages.length ? pages : [[]], tooTall };
}
