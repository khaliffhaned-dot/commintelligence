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

const wide = () => window.matchMedia('(min-width: 1024px)').matches;
const offIf = (el: Element, off: boolean) => el.classList.toggle('ws-off', off);

/** Sector Analysis: on a wide screen a click on a sector row reads its headlines in a panel beside the table. */
function sectorInspector(v: HTMLElement): void {
    const card = v.querySelector<HTMLElement>(':scope > .card');
    if (!card || v.querySelector('.ws-split') || !card.querySelector('[data-sector]')) return;
    const pane = document.createElement('aside'); pane.className = 'card ws-inspector'; pane.setAttribute('aria-live', 'polite'); pane.setAttribute('aria-label', 'Sector detail');
    const body = document.createElement('div'); body.className = 'card-body';
    const hint = document.createElement('p'); hint.className = 'text-secondary'; hint.textContent = 'Choose a sector to read its latest headlines here.'; body.appendChild(hint); pane.appendChild(body);
    split(v, [card], [pane], 'ws-split--60');
    let watch: MutationObserver | null = null, busy = false;
    const show = (tr: HTMLTableRowElement) => {
        const btn = tr.querySelector<HTMLElement>('[data-sector]'); if (!btn) return;
        const sector = btn.dataset.sector || '';
        const detail = [...v.querySelectorAll<HTMLElement>('.sector-detail')].find((r) => r.dataset.detail === sector);
        const cell = detail?.firstElementChild as HTMLElement | undefined;
        card.querySelectorAll('tr.is-selected').forEach((r) => r.classList.remove('is-selected')); tr.classList.add('is-selected');
        const cells = tr.querySelectorAll('td');
        const paint = () => {
            body.replaceChildren();
            const h = document.createElement('h3'); h.textContent = sector;
            const meta = document.createElement('p'); meta.className = 'text-secondary';
            meta.textContent = (cells[1]?.textContent || '').trim() + ' articles · positive / neutral / negative ' + (cells[2]?.textContent || '').trim() + ' · net ' + (cells[3]?.textContent || '').trim();
            body.append(h, meta);
            if (cell) { const copy = cell.cloneNode(true) as HTMLElement; copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id')); body.appendChild(copy); tidy(body); }
        };
        watch?.disconnect();
        if (cell) { watch = new MutationObserver(paint); watch.observe(cell, { childList: true, subtree: true }); }
        if (detail?.classList.contains('hidden') && !busy) { busy = true; btn.click(); busy = false; } // the table's own button loads the headlines into its row
        paint();
    };
    card.addEventListener('click', (e) => {
        const t = e.target as HTMLElement;
        if (!wide() || busy || t.closest('a, th, input, select')) return;
        const tr = t.closest<HTMLTableRowElement>('tbody tr');
        if (!tr || tr.classList.contains('sector-detail')) return;
        setTimeout(() => show(tr), 0); // after the table's own click handler has run
    });
}

/** Image Analysis: a strip of the images analysed in this visit, each opening its saved (read-only) result. */
const recentImages: { src: string; thumb: string; label: string; at: number; nodes: Node[] }[] = [];
function recentStrip(v: HTMLElement): void {
    const res = v.querySelector<HTMLElement>('#image-analysis-results-container'), grid = v.querySelector<HTMLElement>('.veritas-grid');
    if (!res || !grid) return;
    let strip = v.querySelector<HTMLElement>('.ws-recent');
    if (!strip) { strip = document.createElement('section'); strip.className = 'ws-recent card'; strip.setAttribute('aria-label', 'Recent analyzed images'); grid.after(strip); }
    const paint = () => {
        const s = strip!;
        s.hidden = !recentImages.length;
        s.replaceChildren();
        const h = document.createElement('h3'); h.textContent = 'Recent analyzed images'; s.appendChild(h);
        const row = document.createElement('div'); row.className = 'ws-recent__row'; s.appendChild(row);
        recentImages.forEach((r) => {
            const b = document.createElement('button'); b.type = 'button'; b.className = 'ws-recent__item';
            b.title = r.label + ' · ' + new Date(r.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
            const img = document.createElement('img'); img.src = r.thumb; img.alt = ''; b.appendChild(img);
            const cap = document.createElement('span'); cap.textContent = r.label; b.appendChild(cap);
            b.addEventListener('click', () => {
                res.dataset.wsSnap = '1';
                const note = document.createElement('p'); note.className = 'ws-snapnote text-secondary';
                note.textContent = 'Saved result from ' + new Date(r.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) + '. Analyze again for a fresh one.';
                res.replaceChildren(note, ...r.nodes.map((n) => n.cloneNode(true)));
                res.querySelectorAll('button').forEach((x) => x.remove());
            });
            row.appendChild(b);
        });
    };
    const record = () => {
        if (res.dataset.wsSnap) { delete res.dataset.wsSnap; return; }
        const img = res.querySelector<HTMLImageElement>('img[alt="Analyzed image"]');
        if (!img || recentImages[0]?.src === img.src) return;
        const add = () => {
            if (recentImages[0]?.src === img.src) return;
            let thumb = img.src;
            try {
                const k = 120 / Math.max(img.naturalWidth || 120, img.naturalHeight || 120), c = document.createElement('canvas');
                c.width = Math.max(1, Math.round((img.naturalWidth || 120) * k)); c.height = Math.max(1, Math.round((img.naturalHeight || 120) * k));
                c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); thumb = c.toDataURL('image/jpeg', 0.7);
            } catch { /* the full image stands in */ }
            const safety = (res.textContent || '').match(/High-Risk|Safe|Neutral/)?.[0] || 'Analyzed';
            recentImages.unshift({ src: img.src, thumb, label: safety, at: Date.now(), nodes: [...res.childNodes].map((n) => n.cloneNode(true)) });
            if (recentImages.length > 6) recentImages.length = 6;
            paint();
        };
        if (img.complete) add(); else img.addEventListener('load', add, { once: true });
    };
    if (!res.dataset.wsRec) { res.dataset.wsRec = '1'; new MutationObserver(record).observe(res, { childList: true }); }
    if (strip.dataset.n !== String(recentImages.length)) { strip.dataset.n = String(recentImages.length); paint(); }
}

/** Newsroom: fill the release editor from a Composer draft. */
function newsroomImport(v: HTMLElement): void {
    const editor = v.querySelector<HTMLElement>('#nr-editor');
    if (!editor || editor.querySelector('#nr-import')) return;
    const anchor = editor.querySelector('#nr-new') || editor.querySelector('#nr-save');
    if (!anchor) return;
    const btn = document.createElement('button'); btn.type = 'button'; btn.id = 'nr-import'; btn.className = 'btn btn-outline'; btn.textContent = 'Import from Composer';
    const panel = document.createElement('div'); panel.className = 'ws-import'; panel.hidden = true; panel.setAttribute('aria-live', 'polite');
    anchor.after(' ', btn); btn.after(panel);
    const put = (id: string, value: string) => { const el = editor.querySelector<HTMLInputElement | HTMLTextAreaElement>('#' + id); if (el) { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); } };
    btn.addEventListener('click', async () => {
        if (!panel.hidden) { panel.hidden = true; return; }
        panel.hidden = false; panel.textContent = 'Loading your Composer drafts…';
        try {
            const res = await fetch('/api/draft', { credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' } });
            const data = await res.json();
            const options: { headline: string; body: string; cta: string }[] = [];
            for (const h of data.drafts || []) for (const d of h.drafts || []) if (d && (d.headline || d.body)) options.push({ headline: String(d.headline || ''), body: String(d.body || ''), cta: String(d.cta || '') });
            panel.replaceChildren();
            if (!options.length) { panel.textContent = 'No Composer drafts yet. Write one in Composer first.'; return; }
            options.slice(0, 8).forEach((o) => {
                const b = document.createElement('button'); b.type = 'button'; b.className = 'ws-import__item';
                b.textContent = o.headline || o.body.slice(0, 80);
                b.addEventListener('click', () => { put('nr-title', o.headline.slice(0, 160)); put('nr-text', o.body + (o.cta ? '\n\n' + o.cta : '')); panel.hidden = true; });
                panel.appendChild(b);
            });
        } catch { panel.textContent = 'Could not load your Composer drafts.'; }
    });
}

/** Scenario Planner: the three response stages become tabs (with All first), and the plan can be copied. */
function scenarioStages(v: HTMLElement): void {
    const plan = v.querySelector<HTMLElement>('#scenario-plan-export-content');
    const stages = plan ? [...plan.querySelectorAll<HTMLElement>('.plan-stage-card')] : [];
    if (!plan || stages.length < 3 || plan.querySelector('.ws-stagebar')) return;
    const bar = document.createElement('div'); bar.className = 'ws-stagebar'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Plan stages');
    const labels = ['All', ...stages.map((s) => (s.querySelector('h4')?.textContent || 'Stage').split('(')[0].trim())];
    const btns = labels.map((l, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ws-tab'; b.textContent = l; b.addEventListener('click', () => pick(i)); bar.appendChild(b); return b; });
    const pick = (i: number) => { btns.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j))); stages.forEach((s, j) => offIf(s, i !== 0 && i - 1 !== j)); };
    const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'btn btn-outline ws-stagebar__copy'; copy.textContent = 'Copy plan';
    copy.addEventListener('click', async () => {
        const text = (plan.querySelector('h3')?.textContent || 'Response plan') + '\n\n' + stages.map((s) => (s.querySelector('h4')?.textContent || '') + '\n' + [...s.querySelectorAll('li')].map((li) => '- ' + (li.textContent || '').trim()).join('\n')).join('\n\n');
        try { await navigator.clipboard.writeText(text); copy.textContent = 'Copied'; } catch { copy.textContent = 'Copy failed'; }
        setTimeout(() => { copy.textContent = 'Copy plan'; }, 1800);
    });
    bar.appendChild(copy);
    stages[0].before(bar); pick(0);
    // the PDF export reads the whole plan, so it always starts from All
    v.querySelector('#export-scenario-pdf-button')?.addEventListener('click', () => pick(0), true);
}

/** Reputation Monitor: All / Negative / Reviewed over the timeline. */
let repTone: 'all' | 'neg' | 'rev' = 'all';
function reputationTone(v: HTMLElement): void {
    const groups = v.querySelector<HTMLElement>('.rep-groups');
    if (!groups) return;
    let bar = v.querySelector<HTMLElement>('.rep-tone');
    if (!bar) {
        bar = document.createElement('div'); bar.className = 'rep-tone'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Filter the timeline');
        ([['all', 'All'], ['neg', 'Negative'], ['rev', 'Reviewed']] as const).forEach(([k, l]) => {
            const b = document.createElement('button'); b.type = 'button'; b.className = 'cc-filter'; b.textContent = l; b.dataset.tone = k;
            b.addEventListener('click', () => { repTone = k; reputationTone(v); });
            bar!.appendChild(b);
        });
        groups.before(bar);
    }
    bar.querySelectorAll<HTMLElement>('[data-tone]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tone === repTone)));
    groups.querySelectorAll<HTMLElement>('li.dash-headline').forEach((li) => {
        const neg = !!li.querySelector('.sentiment-tag--negative'), rev = /\(reviewed\)/.test(li.textContent || '');
        offIf(li, (repTone === 'neg' && !neg) || (repTone === 'rev' && !rev));
    });
    groups.querySelectorAll<HTMLElement>('details.rep-group').forEach((g) => offIf(g, repTone !== 'all' && !g.querySelector('li.dash-headline:not(.ws-off)')));
    groups.querySelectorAll<HTMLElement>('.rep-year').forEach((y) => {
        let n = y.nextElementSibling, any = false;
        while (n && !n.classList.contains('rep-year')) { if (n.matches('details.rep-group') && !n.classList.contains('ws-off')) any = true; n = n.nextElementSibling; }
        offIf(y, repTone !== 'all' && !any);
    });
}

/** Media List: a sticky search and filter bar over the contacts table. */
let contactFilter: 'all' | 'checked' | 'needs' | 'email' = 'all', contactQuery = '';
function contactsBar(v: HTMLElement): void {
    const table = v.querySelector<HTMLTableElement>('table');
    const card = table?.closest<HTMLElement>('.card');
    if (!table || !card || !/^Contacts/.test(h3(card))) return;
    let bar = card.querySelector<HTMLElement>('.ct-bar');
    if (!bar) {
        bar = document.createElement('div'); bar.className = 'ct-bar';
        const q = document.createElement('input'); q.type = 'search'; q.className = 'input input-bordered'; q.placeholder = 'Search name, outlet, beat or email'; q.setAttribute('aria-label', 'Search contacts'); q.value = contactQuery;
        q.addEventListener('input', () => { contactQuery = q.value; contactsBar(v); });
        bar.appendChild(q);
        ([['all', 'All'], ['checked', 'Checked'], ['needs', 'Needs check'], ['email', 'With email']] as const).forEach(([k, l]) => {
            const b = document.createElement('button'); b.type = 'button'; b.className = 'cc-filter'; b.textContent = l; b.dataset.f = k;
            b.addEventListener('click', () => { contactFilter = k; contactsBar(v); });
            bar!.appendChild(b);
        });
        const n = document.createElement('span'); n.className = 'ct-bar__n text-secondary'; n.setAttribute('role', 'status'); bar.appendChild(n);
        card.querySelector('.card-body.pb-0')?.after(bar);
    }
    bar.querySelectorAll<HTMLElement>('[data-f]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.f === contactFilter)));
    const term = contactQuery.trim().toLowerCase();
    let shown = 0, total = 0;
    table.querySelectorAll<HTMLTableRowElement>('tbody > tr').forEach((tr) => {
        if (tr.querySelector('input[data-edit]') || !tr.querySelector('[data-verify-contact]')) return; // a row being edited, or the empty-list row
        total++;
        const checked = !!tr.querySelector('.ep-badge--verified'), email = !!tr.querySelector('a[href^="mailto:"]');
        const ok = (contactFilter === 'all' || (contactFilter === 'checked' && checked) || (contactFilter === 'needs' && !checked) || (contactFilter === 'email' && email))
            && (!term || (tr.textContent || '').toLowerCase().includes(term));
        offIf(tr, !ok); if (ok) shown++;
    });
    const n = bar.querySelector('.ct-bar__n'); if (n) n.textContent = shown === total ? total + ' contacts' : shown + ' of ' + total;
}

// ---- the screens ----
const screens: Record<string, (v: HTMLElement) => void> = {
    'nusapulse-insights-view': (v) => { sectorInspector(v); },
    'signal-image-analysis-view': (v) => { recentStrip(v); },
    'aegis-reputation-view': (v) => { reputationTone(v); },
    'veritas-claim-view': (v) => {
        split(v, [v.querySelector<HTMLElement>(':scope > .card')], [v.querySelector<HTMLElement>('#claim-results')], 'ws-split--45');
    },
    'aegis-scenario-view': (v) => {
        const card = v.querySelector<HTMLElement>('#generate-plan-button')?.closest<HTMLElement>('.card');
        split(v, [card], [v.querySelector<HTMLElement>('#scenario-plan-output')], 'ws-split--40');
        scenarioStages(v);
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
        newsroomImport(v);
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
        contactsBar(v);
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
    for (const id of ['nusapulse-map-view', 'signal-feed-view', 'dashboard-overview-view']) {
        const view = root.getElementById(id);
        if (!view || view.dataset.wsWired === '1') continue;
        view.dataset.wsWired = '1';
        let queued = false;
        new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; tidy(view); }); } }).observe(view, { childList: true, subtree: true });
        tidy(view);
    }
}
