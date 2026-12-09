// The order a person has chosen for the briefing's sections and key numbers, and how it is kept.
//
// The order is a convenience for one person on one browser, so it lives in localStorage and nowhere else: it never reaches the server and
// is never shared. Storage can be blocked, full or hold something an older version wrote, so every read is checked against the sections the
// page has NOW, and every failure falls back to the default order instead of breaking the page.

export const LAYOUT_KEY = 'prvail.dash.layout.v1';

export interface Layout { blocks: string[]; kpis: string[] }

/**
 * A stored order made safe: ids the page no longer has are dropped, repeats are dropped, and ids the page has but the stored order does not
 * (a section added after it was saved) are placed after the section that came before them by default, so a new section shows up where it
 * belongs rather than at the very end.
 */
export function normaliseOrder(stored: unknown, defaults: readonly string[]): string[] {
    const known = new Set(defaults);
    const out: string[] = [];
    if (Array.isArray(stored)) for (const id of stored) if (typeof id === 'string' && known.has(id) && !out.includes(id)) out.push(id);
    defaults.forEach((id, i) => {
        if (out.includes(id)) return;
        const before = i > 0 ? out.indexOf(defaults[i - 1]) : -1;
        out.splice(before + 1, 0, id);
    });
    return out;
}

/**
 * Moves `id` to position `to` among the sections that are showing. A section that is not showing (the first-run checklist, once done)
 * keeps its own slot, so it comes back in the same place if it ever returns.
 */
export function moveTo(order: readonly string[], visible: readonly string[], id: string, to: number): string[] {
    const shown = order.filter((x) => visible.includes(x));
    const from = shown.indexOf(id);
    if (from < 0) return [...order];
    const target = Math.max(0, Math.min(shown.length - 1, to));
    if (from === target) return [...order];
    const next = [...shown];
    next.splice(from, 1);
    next.splice(target, 0, id);
    let k = 0;
    return order.map((x) => (visible.includes(x) ? next[k++] : x));
}

export const sameOrder = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** What was saved, made safe against the sections that exist now. Never throws. */
export function loadLayout(blockIds: readonly string[], kpiIds: readonly string[], storage: Pick<Storage, 'getItem'> | null): Layout {
    let raw: any = null;
    try { raw = storage ? JSON.parse(storage.getItem(LAYOUT_KEY) || 'null') : null; } catch { raw = null; }
    return { blocks: normaliseOrder(raw && raw.blocks, blockIds), kpis: normaliseOrder(raw && raw.kpis, kpiIds) };
}

/** Saves the layout, or clears the entry when it is the default. Returns false when storage refused, so the page can say so. */
export function saveLayout(layout: Layout, blockIds: readonly string[], kpiIds: readonly string[], storage: Pick<Storage, 'setItem' | 'removeItem'> | null): boolean {
    try {
        if (!storage) return false;
        if (sameOrder(layout.blocks, blockIds) && sameOrder(layout.kpis, kpiIds)) storage.removeItem(LAYOUT_KEY);
        else storage.setItem(LAYOUT_KEY, JSON.stringify(layout));
        return true;
    } catch { return false; }
}
