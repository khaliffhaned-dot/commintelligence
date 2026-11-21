// Sortable columns for every analysis table, in one place: any table with the class "measure-table" gets click-to-sort headers.
// A table that already has its own sorting (buttons in its headers) or has expandable detail rows is left alone.

/** The number in a cell ("▲ 12%", "1,204", "-33"), or null when the cell is text. */
export function cellNumber(text: string): number | null {
    const t = String(text).replace(/[▲▼,%\s]/g, '').replace(/^\+/, '');
    if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
    const n = Number(t);
    return /▼/.test(text) ? -Math.abs(n) : n;
}

/** Orders two cells: numbers by value, text alphabetically, and empty cells always last whichever way it is sorted. */
export function compareCells(a: string, b: string, dir: 'asc' | 'desc'): number {
    const ea = !a.trim(), eb = !b.trim();
    if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
    const na = cellNumber(a), nb = cellNumber(b);
    const base = na !== null && nb !== null ? na - nb : a.trim().localeCompare(b.trim(), undefined, { sensitivity: 'base', numeric: true });
    return dir === 'asc' ? base : -base;
}

export function initTableSort() {
    const enhance = (table: HTMLTableElement) => {
        if (table.dataset.sortable) return;
        const head = table.tHead && table.tHead.rows[0];
        const body = table.tBodies[0];
        if (!head || !body) return;
        const rows = Array.from(body.rows);
        if (rows.length < 2 || rows.some((r) => r.querySelector('td[colspan]')) || head.querySelector('button')) return;
        table.dataset.sortable = '1';
        const ths = Array.from(head.cells);
        ths.forEach((th, col) => {
            const label = th.textContent?.trim() || '';
            if (!label) return;
            th.setAttribute('aria-sort', 'none');
            th.innerHTML = '';
            const btn = document.createElement('button');
            btn.type = 'button'; btn.className = 'th-sort'; btn.textContent = label;
            th.appendChild(btn);
            btn.addEventListener('click', () => {
                const dir = th.getAttribute('aria-sort') === 'ascending' ? 'desc' : 'asc';
                ths.forEach((x) => { x.setAttribute('aria-sort', 'none'); const b = x.querySelector('button'); if (b) b.textContent = (x.textContent || '').replace(/ [▲▼]$/, ''); });
                th.setAttribute('aria-sort', dir === 'asc' ? 'ascending' : 'descending');
                btn.textContent = `${label} ${dir === 'asc' ? '▲' : '▼'}`;
                Array.from(body.rows).sort((a, b) => compareCells(a.cells[col]?.textContent || '', b.cells[col]?.textContent || '', dir)).forEach((r) => body.appendChild(r));
                btn.focus();
            });
        });
    };
    const scan = () => document.querySelectorAll<HTMLTableElement>('table.measure-table').forEach(enhance);
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
    scan();
}
