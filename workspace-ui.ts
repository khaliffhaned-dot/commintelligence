// Workspace layouts for the working screens. Each screen is drawn by its own renderer; this module reshapes what they drew, after the fact, by
// moving the existing elements (never rewriting them), so every id, listener, API call and disclaimer stays exactly as the renderer made it.
// Every step is idempotent: a screen that is drawn again is reshaped again, and one already reshaped is left alone.

/** Text with HTML entities such as &#039; and &#8211; turned into the characters they stand for (they arrive double-encoded from some feeds). */
export function decodeEntities(s: string): string {
    if (!/&(#\d+|#x[0-9a-f]+|amp|quot|apos|lt|gt|nbsp);/i.test(s)) return s;
    return s.replace(/&(#\d+|#x[0-9a-f]+|amp|quot|apos|lt|gt|nbsp);/gi, (m, e: string) => {
        const k = e.toLowerCase();
        if (k[0] === '#') { const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
        return ({ amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' } as Record<string, string>)[k] ?? m;
    });
}

const h3 = (el: Element) => (el.querySelector('h3')?.textContent || '').trim();
const cardsOf = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>('.card, details.card')];
const byHeading = (root: ParentNode, re: RegExp) => cardsOf(root).find((c) => re.test(h3(c)));

/** Puts the left elements in one column and the right elements in another, side by side on a wide screen and stacked on a phone. */
function split(view: HTMLElement, left: (HTMLElement | null | undefined)[], right: (HTMLElement | null | undefined)[], cls: string): void {
    if (view.querySelector(':scope .ws-split')) return;
    const L = left.filter(Boolean) as HTMLElement[], R = right.filter(Boolean) as HTMLElement[];
    if (!L.length || !R.length) return;
    const wrap = document.createElement('div'); wrap.className = 'ws-split ' + cls;
    const a = document.createElement('div'); a.className = 'ws-split__left';
    const b = document.createElement('div'); b.className = 'ws-split__right';
    L[0].before(wrap);
    L.forEach((n) => a.appendChild(n)); R.forEach((n) => b.appendChild(n));
    wrap.append(a, b);
}

/** Turns an existing card into a slide-over panel opened by a button in the screen's header. Returns the opener. */
function drawer(view: HTMLElement, card: HTMLElement, label: string, primary = false): () => void {
    card.classList.add('ws-drawer');
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', label);
    let backdrop = view.querySelector<HTMLElement>('.ws-backdrop');
    if (!backdrop) { backdrop = document.createElement('div'); backdrop.className = 'ws-backdrop'; view.appendChild(backdrop); }
    const close = () => { view.querySelectorAll('.ws-drawer.is-open').forEach((d) => d.classList.remove('is-open')); view.classList.remove('ws-drawer-open'); };
    const open = () => { close(); card.classList.add('is-open'); view.classList.add('ws-drawer-open'); card.querySelector<HTMLElement>('input, textarea, select, button')?.focus(); };
    if (!card.querySelector('.ws-drawer__close')) {
        const x = document.createElement('button'); x.type = 'button'; x.className = 'btn btn-outline ws-drawer__close'; x.textContent = 'Close';
        x.addEventListener('click', close); card.prepend(x);
    }
    if (!(backdrop as HTMLElement & { _w?: boolean })._w) {
        (backdrop as HTMLElement & { _w?: boolean })._w = true;
        backdrop.addEventListener('click', close);
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    }
    let bar = view.querySelector<HTMLElement>('.view-header .ws-actions');
    if (!bar) { bar = document.createElement('div'); bar.className = 'ws-actions'; (view.querySelector('.view-header') || view).appendChild(bar); }
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + (primary ? 'btn-primary' : 'btn-outline'); b.textContent = label;
    b.addEventListener('click', open); bar.appendChild(b);
    return open;
}

function tabs(view: HTMLElement, panels: { label: string; nodes: (HTMLElement | null | undefined)[] }[]): void {
    if (view.querySelector(':scope .ws-tabs')) return;
    const live = panels.map((p) => ({ label: p.label, nodes: p.nodes.filter(Boolean) as HTMLElement[] })).filter((p) => p.nodes.length);
    if (live.length < 2) return;
    // the bar goes where the earliest of the panels' elements is now
    const all = live.flatMap((p) => p.nodes).sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const bar = document.createElement('div'); bar.className = 'ws-tabs'; bar.setAttribute('role', 'tablist');
    all[0].before(bar);
    const hosts = live.map((p) => { const d = document.createElement('div'); d.className = 'ws-tabpanel'; d.setAttribute('role', 'tabpanel'); p.nodes.forEach((n) => d.appendChild(n)); return d; });
    let ref: HTMLElement = bar;
    hosts.forEach((h) => { ref.after(h); ref = h; });
    const btns = live.map((p, i) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'tab'); b.className = 'ws-tab'; b.textContent = p.label; b.addEventListener('click', () => show(i)); bar.appendChild(b); return b; });
    const show = (i: number) => { btns.forEach((b, j) => { b.setAttribute('aria-selected', String(i === j)); hosts[j].hidden = i !== j; }); };
    show(0);
}

// ---- the screens ----
const screens: Record<string, (v: HTMLElement) => void> = {
    'veritas-claim-view': (v) => {
        split(v, [v.querySelector<HTMLElement>(':scope > .card')], [v.querySelector<HTMLElement>('#claim-results')], 'ws-split--45');
    },
    'aegis-scenario-view': (v) => {
        const card = v.querySelector<HTMLElement>('#generate-plan-button')?.closest<HTMLElement>('.card');
        split(v, [card], [v.querySelector<HTMLElement>('#scenario-plan-output')], 'ws-split--40');
    },
    'amplify-composer-view': (v) => {
        split(v, [v.querySelector<HTMLElement>('#cmp-brief')?.closest<HTMLElement>('.card'), v.querySelector<HTMLElement>('details.cmp-voice')],
            [v.querySelector<HTMLElement>('#cmp-results'), v.querySelector<HTMLElement>('#cmp-history')?.closest<HTMLElement>('.card')], 'ws-split--45');
    },
    'engage-newsroom-view': (v) => {
        const editor = v.querySelector<HTMLElement>('#nr-editor');
        if (editor && !editor.classList.contains('ws-drawer')) drawer(v, editor, 'Write a release', true);
        tabs(v, [
            { label: 'Releases & Drafts', nodes: [byHeading(v, /^Releases$/)] },
            { label: 'Media Kit', nodes: [v.querySelector<HTMLElement>('#nr-media')] },
            { label: 'Newsroom Settings', nodes: [byHeading(v, /^Newsroom page$/)] },
        ]);
    },
    'outreach-contacts-view': (v) => {
        const header = v.querySelector<HTMLElement>('.view-header');
        const contacts = cardsOf(v).find((c) => /^Contacts/.test(h3(c)));
        if (contacts && header && header.nextElementSibling !== contacts && !v.querySelector('.ws-actions')) header.after(contacts);
        const add = byHeading(v, /^Add a contact/), cov = byHeading(v, /^Find journalists/), dir = byHeading(v, /^Media directory/), io = byHeading(v, /^Import or export/);
        if (add && !add.classList.contains('ws-drawer')) drawer(v, add, '+ Add Contact', true);
        if (cov && dir && !cov.classList.contains('ws-drawer')) {
            // one panel for both ways of finding journalists, with a tab each
            const shell = document.createElement('div'); shell.className = 'card';
            cov.before(shell); shell.append(cov, dir);
            cov.classList.add('ws-flat'); dir.classList.add('ws-flat');
            drawer(v, shell, 'Discover Journalists');
            tabs(shell, [{ label: 'From Coverage Bylines', nodes: [cov] }, { label: 'Malaysian Media Directory', nodes: [dir] }]);
        }
        if (io && !io.classList.contains('ws-drawer')) drawer(v, io, 'Import / Export CSV');
    },
    'measure-indicators-view': (v) => {
        if (v.querySelector('.amec-board')) return;
        const labels = [...(v.querySelector<HTMLSelectElement>('#ind-stage')?.options || [])].map((o) => (o.textContent || '').trim());
        const stageCards = labels.map((l) => cardsOf(v).find((c) => h3(c) === l)).filter(Boolean) as HTMLElement[];
        if (stageCards.length < 3) return;
        const board = document.createElement('div'); board.className = 'amec-board';
        stageCards[0].before(board);
        const stageSel = v.querySelector<HTMLSelectElement>('#ind-stage');
        stageCards.forEach((c) => {
            board.appendChild(c); c.classList.add('amec-stage');
            const add = document.createElement('button'); add.type = 'button'; add.className = 'amec-add'; add.textContent = '+ Add';
            add.setAttribute('aria-label', 'Add an indicator to ' + h3(c));
            add.addEventListener('click', () => {
                const opt = [...(stageSel?.options || [])].find((o) => o.textContent?.trim() === h3(c));
                if (stageSel && opt) stageSel.value = opt.value;
                v.querySelector<HTMLElement>('#ind-name')?.focus(); v.querySelector('#ind-name')?.scrollIntoView({ block: 'center' });
            });
            c.querySelector('h3')?.after(add);
        });
    },
    'measure-methodology-view': (v) => {
        const c = byHeading(v, /^Data and method/);
        c?.parentElement?.classList.add('ws-audit');
    },
    'outreach-pitches-view': (v) => {
        const a = byHeading(v, /^Needs attention today/), f = byHeading(v, /^Where pitches get to/);
        if (a && f && !v.querySelector('.ws-strip')) { const s = document.createElement('div'); s.className = 'ws-strip'; a.before(s); s.append(a, f); }
    },
};

function tidy(view: HTMLElement): void {
    // headlines arrive with entities such as &#039; spelled out: show the characters
    view.querySelectorAll<HTMLElement>('.dash-headline a, .mention-card__content a, .rep-group li a').forEach((a) => {
        for (const n of a.childNodes) if (n.nodeType === 3 && n.nodeValue && n.nodeValue.includes('&')) { const d = decodeEntities(n.nodeValue); if (d !== n.nodeValue) n.nodeValue = d; }
    });
}

export function initWorkspaceUi(root: Document = document): void {
    for (const [id, run] of Object.entries(screens)) {
        const view = root.getElementById(id);
        if (!view || view.dataset.wsWired === '1') continue;
        view.dataset.wsWired = '1';
        let queued = false;
        const go = () => { queued = false; try { run(view); tidy(view); } catch { /* a layout that cannot be applied leaves the screen as drawn */ } };
        new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(go); } }).observe(view, { childList: true, subtree: true });
        go();
    }
    for (const id of ['aegis-reputation-view', 'nusapulse-map-view', 'signal-feed-view', 'dashboard-overview-view']) {
        const view = root.getElementById(id);
        if (!view || view.dataset.wsWired === '1') continue;
        view.dataset.wsWired = '1';
        let queued = false;
        new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; tidy(view); }); } }).observe(view, { childList: true, subtree: true });
        tidy(view);
    }
}
