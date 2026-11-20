// A keyboard command palette (Ctrl+K or Cmd+K): jump to any module, switch client, or flip the theme without hunting through the menu.
export type Command = { id: string; label: string; group: string; hint?: string; run: () => void };

/** Orders commands for a query: starts-with beats word-starts-with beats contains beats letters-in-order. No query keeps the given order. Non-matches are dropped. */
export function rankCommands<T extends { label: string; group: string }>(items: T[], query: string): T[] {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    const score = (it: T): number => {
        const l = it.label.toLowerCase(), g = it.group.toLowerCase();
        if (l.startsWith(q)) return 0;
        if (l.split(/[\s:·\-/&]+/).some((w) => w.startsWith(q))) return 1;
        if (l.includes(q)) return 2;
        if (`${g} ${l}`.includes(q)) return 3;
        let i = 0;
        for (const ch of l) if (ch === q[i]) i++;
        return i === q.length ? 4 : -1;
    };
    return items.map((it, i) => ({ it, s: score(it), i })).filter((x) => x.s >= 0).sort((a, b) => a.s - b.s || a.i - b.i).map((x) => x.it);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

export function initCommandPalette(getCommands: () => Command[], enabled: () => boolean = () => true) {
    let root: HTMLElement | null = null, opener: HTMLElement | null = null, shown: Command[] = [], active = 0;

    const close = () => { root?.remove(); root = null; opener?.focus?.(); };
    const paint = (list: HTMLElement, input: HTMLInputElement) => {
        const all = getCommands();
        shown = rankCommands(all, input.value).slice(0, 30);
        active = Math.min(active, Math.max(0, shown.length - 1));
        let lastGroup = '';
        list.innerHTML = shown.map((c, i) => {
            const head = c.group !== lastGroup ? `<li class="cmdk__group" role="presentation">${esc(c.group)}</li>` : '';
            lastGroup = c.group;
            return `${head}<li id="cmdk-opt-${i}" role="option" class="cmdk__item${i === active ? ' is-active' : ''}" aria-selected="${i === active}" data-i="${i}"><span>${esc(c.label)}</span>${c.hint ? `<span class="cmdk__hint">${esc(c.hint)}</span>` : ''}</li>`;
        }).join('') || '<li class="cmdk__empty" role="presentation">No match. Try a module or client name.</li>';
        input.setAttribute('aria-activedescendant', shown.length ? `cmdk-opt-${active}` : '');
        list.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
    };
    const open = () => {
        if (root || !enabled()) return;
        opener = document.activeElement as HTMLElement;
        root = document.createElement('div');
        root.className = 'cmdk';
        root.innerHTML = `<div class="cmdk__panel" role="dialog" aria-modal="true" aria-label="Search and jump"><input class="cmdk__input" type="text" role="combobox" aria-expanded="true" aria-controls="cmdk-list" aria-autocomplete="list" placeholder="Jump to a module, client or action" autocomplete="off" spellcheck="false" /><ul id="cmdk-list" class="cmdk__list" role="listbox" aria-label="Results"></ul><div class="cmdk__foot">Up and down to move, Enter to go, Esc to close</div></div>`;
        document.body.appendChild(root);
        const input = root.querySelector('input') as HTMLInputElement, list = root.querySelector('ul') as HTMLElement;
        active = 0; paint(list, input); input.focus();
        const go = (i: number) => { const c = shown[i]; if (!c) return; close(); c.run(); };
        input.addEventListener('input', () => { active = 0; paint(list, input); });
        input.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(shown.length - 1, active + 1); paint(list, input); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); paint(list, input); }
            else if (e.key === 'Enter') { e.preventDefault(); go(active); }
            else if (e.key === 'Escape') { e.preventDefault(); close(); }
            else if (e.key === 'Tab') e.preventDefault(); // focus stays in the box while it is open
        });
        list.addEventListener('click', (e) => { const li = (e.target as HTMLElement).closest('[data-i]') as HTMLElement | null; if (li) go(Number(li.dataset.i)); });
        root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
    };
    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); root ? close() : open(); }
    });
    document.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest?.('[data-open-palette]')) open(); });
}
