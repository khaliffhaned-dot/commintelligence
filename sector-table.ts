// Sector Analysis table: sorting and the total row. Pure, so it can be tested.
export type SectorRow = { sector: string; n: number; pos: number; neu: number; neg: number; prevN: number | null };
export type SectorSort = { key: 'sector' | 'n' | 'net' | 'change'; dir: 'asc' | 'desc' };

/** Net sentiment as a whole percentage: (positive - negative) / articles. 0 when there are no articles. */
export const netPct = (pos: number, neg: number, n: number): number => (n > 0 ? Math.round(((pos - neg) / n) * 100) : 0);
/** Change vs the previous week in %, or null when there is no history for that sector. */
export const changePct = (n: number, prevN: number | null): number | null => (prevN ? Math.round(((n - prevN) / prevN) * 100) : null);

const value = (r: SectorRow, key: SectorSort['key']): string | number | null =>
    key === 'sector' ? r.sector.toLowerCase() : key === 'n' ? r.n : key === 'net' ? netPct(r.pos, r.neg, r.n) : changePct(r.n, r.prevN);

/** A sorted copy. Rows with no value (no change history) always go last, whichever way it is sorted. Ties keep the larger coverage first. */
export function sortSectors(rows: SectorRow[], sort: SectorSort): SectorRow[] {
    const m = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
        const x = value(a, sort.key), y = value(b, sort.key);
        if (x === null && y === null) return b.n - a.n;
        if (x === null) return 1;
        if (y === null) return -1;
        if (x < y) return -1 * m;
        if (x > y) return 1 * m;
        return b.n - a.n;
    });
}

/** The roll-up across every sector. The change is only given when every sector with coverage has a previous week to compare with. */
export function sectorTotal(rows: SectorRow[]) {
    const t = rows.reduce((s, r) => ({ n: s.n + r.n, pos: s.pos + r.pos, neu: s.neu + r.neu, neg: s.neg + r.neg, prev: s.prev + (r.prevN || 0), hasPrev: s.hasPrev && r.prevN !== null }), { n: 0, pos: 0, neu: 0, neg: 0, prev: 0, hasPrev: rows.length > 0 });
    return { n: t.n, pos: t.pos, neu: t.neu, neg: t.neg, net: netPct(t.pos, t.neg, t.n), change: t.hasPrev ? changePct(t.n, t.prev) : null };
}
