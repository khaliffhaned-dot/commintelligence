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

// ---- AMEC rules (Barcelona Principles V4.0; Macnamara, MEL Manual, 2024) ----
export type Stage = 'input' | 'activity' | 'outtake' | 'outcome' | 'impact';

export interface Balance { counts: Record<Stage, number>; total: number; notes: string[] }

/**
 * A plain check of the measures a client has entered, from the manual's advice: choose a few indicators (the manual suggests 4 to 6 key ones),
 * most of them about outcomes, at least one about impact, and never only inputs and activities. Coverage itself (outputs) is measured by the
 * platform, so it is not counted here.
 */
export function balanceCheck(counts: Partial<Record<Stage, number>>): Balance {
    const c: Record<Stage, number> = { input: counts.input || 0, activity: counts.activity || 0, outtake: counts.outtake || 0, outcome: counts.outcome || 0, impact: counts.impact || 0 };
    const total = c.input + c.activity + c.outtake + c.outcome + c.impact;
    const notes: string[] = [];
    if (!total) return { counts: c, total, notes: ['No measures entered yet. Coverage shows outputs only. Add at least one outcome and one impact measure so the report can say what changed and what it was worth (Principle 6).'] };
    if (!c.outcome) notes.push('No outcome measure. Outputs and out-takes show what was published and how it was received, not what changed in attitude or behaviour.');
    if (!c.impact) notes.push('No impact measure. Add one result for the organisation, such as a sales, enquiry or reputation figure, or say plainly that none could be measured.');
    if (c.input + c.activity > c.outtake + c.outcome + c.impact) notes.push('Most of these measures are inputs and activities. Those give context and benchmarks; the value of the work shows in out-takes, outcomes and impact.');
    if (total > 8) notes.push('That is a lot to track. The manual suggests about 4 to 6 key indicators, mostly outcomes, and warns against trying to measure everything.');
    return { counts: c, total, notes };
}

/** What a result may claim. The manual advises honesty: communication usually contributes to an outcome rather than being its only cause. */
export const CONTRIBUTION_NOTE = 'These results describe coverage and the measures your team entered. They show how communication may have contributed to an outcome, not that it alone caused it. Other things (policy, the economy, competitors) usually play a part.';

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
    // a screen redrawn while a panel was open must not keep the dimmed overlay of the panel that is gone
    if (!view.querySelector('.ws-drawer.is-open')) view.classList.remove('ws-drawer-open');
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
        if (view.dataset.wsEsc !== '1') { view.dataset.wsEsc = '1'; document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); }); }
    }
    card.addEventListener('ws-open', open); // lets the screen open its own panel, e.g. Edit on a table row
    let bar = view.querySelector<HTMLElement>('.view-header .ws-actions');
    if (!bar) { bar = document.createElement('div'); bar.className = 'ws-actions'; (view.querySelector('.view-header') || view).appendChild(bar); }
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + (primary ? 'btn-primary' : 'btn-outline'); b.textContent = label;
    b.addEventListener('click', open); bar.appendChild(b);
    return open;
}

/** Tabs for a screen's cards. `remember` keeps the chosen tab in view.dataset[remember] so a redraw returns to it; `start` is the tab before any choice. */
function tabs(view: HTMLElement, panels: { label: string; nodes: (HTMLElement | null | undefined)[] }[], opts: { remember?: string; start?: number } = {}): void {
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
    const show = (i: number) => { btns.forEach((b, j) => { b.setAttribute('aria-selected', String(i === j)); hosts[j].hidden = i !== j; }); if (opts.remember) view.dataset[opts.remember] = String(i); };
    const saved = opts.remember ? view.dataset[opts.remember] : undefined;
    show(Math.max(0, Math.min(live.length - 1, saved !== undefined && saved !== '' ? Number(saved) || 0 : opts.start ?? 0)));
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


/** Monitor: filter chips with saved views, a checkbox on each story with a bulk toolbar, and J / K to step through the stream. */
const VIEWS_KEY = 'prvail-monitor-views';
const loadViews = (): { name: string; v: Record<string, string> }[] => { try { return JSON.parse(localStorage.getItem(VIEWS_KEY) || '[]'); } catch { return []; } };
const saveViews = (l: { name: string; v: Record<string, string> }[]) => { try { localStorage.setItem(VIEWS_KEY, JSON.stringify(l.slice(-8))); } catch { /* views stay for this visit only */ } };
const FEED_FILTERS = ['feed-filter-sector', 'feed-filter-sentiment', 'feed-filter-risk', 'feed-filter-state', 'feed-filter-audience'];
let keysWired = false;
function monitorWorkspace(v: HTMLElement): void {
    const sels = FEED_FILTERS.map((id) => v.querySelector<HTMLSelectElement>('#' + id)).filter(Boolean) as HTMLSelectElement[];
    const list = v.querySelector<HTMLElement>('#intel-feed-list');
    if (!sels.length || !list) return;
    const setSel = (s: HTMLSelectElement, value: string) => { s.value = value; s.dispatchEvent(new Event('change', { bubbles: true })); };
    let bar = v.querySelector<HTMLElement>('.gfb');
    if (!bar) {
        bar = document.createElement('div'); bar.className = 'gfb'; bar.setAttribute('aria-label', 'Active filters');
        const chips = document.createElement('div'); chips.className = 'gfb__chips';
        const save = document.createElement('button'); save.type = 'button'; save.className = 'btn btn-outline'; save.textContent = 'Save view';
        const tabs = document.createElement('div'); tabs.className = 'gfb__views';
        bar.append(chips, save, tabs);
        v.querySelector('.feed-filters')?.before(bar);
        save.addEventListener('click', () => {
            const state: Record<string, string> = {}; sels.forEach((s) => { if (s.value) state[s.id] = s.value; });
            if (!Object.keys(state).length) return;
            const name = sels.filter((s) => s.value).map((s) => s.selectedOptions[0]?.textContent || s.value).join(' · ').slice(0, 40);
            const l = loadViews().filter((x) => x.name !== name); l.push({ name, v: state }); saveViews(l); monitorWorkspace(v);
        });
    }
    const chips = bar.querySelector<HTMLElement>('.gfb__chips')!, tabs = bar.querySelector<HTMLElement>('.gfb__views')!;
    const sig = sels.map((s) => s.value).join('|') + '#' + JSON.stringify(loadViews());
    if (bar.dataset.sig !== sig) {
        bar.dataset.sig = sig; chips.replaceChildren(); tabs.replaceChildren();
        sels.forEach((s) => {
            if (!s.value) return;
            const label = s.selectedOptions[0]?.textContent || s.value;
            const c = document.createElement('button'); c.type = 'button'; c.className = 'gfb__chip';
            c.textContent = label + ' ×'; c.setAttribute('aria-label', 'Remove filter ' + label);
            c.addEventListener('click', () => setSel(s, '')); chips.appendChild(c);
        });
        if (!chips.children.length) { const n = document.createElement('span'); n.className = 'text-secondary'; n.textContent = 'No filters. Showing everything.'; chips.appendChild(n); }
        loadViews().forEach((sv, i) => {
            const b = document.createElement('button'); b.type = 'button'; b.className = 'gfb__view'; b.textContent = sv.name;
            b.addEventListener('click', () => sels.forEach((s) => setSel(s, sv.v[s.id] || '')));
            const x = document.createElement('button'); x.type = 'button'; x.className = 'gfb__x'; x.textContent = '×'; x.setAttribute('aria-label', 'Delete saved view ' + sv.name);
            x.addEventListener('click', () => { const l = loadViews(); l.splice(i, 1); saveViews(l); monitorWorkspace(v); });
            const g = document.createElement('span'); g.className = 'gfb__vw'; g.append(b, x); tabs.appendChild(g);
        });
    }
    sels.forEach((s) => { if (!s.dataset.gfb) { s.dataset.gfb = '1'; s.addEventListener('change', () => setTimeout(() => monitorWorkspace(v), 0)); } });
    // a checkbox on every story
    list.querySelectorAll<HTMLElement>('.signal-mention-card').forEach((card) => {
        if (card.querySelector('.ws-pick') || !card.querySelector('.mention-card__content a')) return;
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.className = 'ws-pick'; cb.setAttribute('aria-label', 'Select this story');
        cb.addEventListener('change', () => bulkBar(v));
        card.prepend(cb);
    });
    bulkBar(v);
    if (!keysWired) {
        keysWired = true;
        document.addEventListener('keydown', (e) => {
            const view = document.getElementById('signal-feed-view');
            if (!view || view.classList.contains('view-hidden') || (e.key !== 'j' && e.key !== 'k') || e.ctrlKey || e.metaKey || e.altKey) return;
            if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
            const cards = [...view.querySelectorAll<HTMLElement>('#intel-feed-list .signal-mention-card')]; if (!cards.length) return;
            const cur = cards.findIndex((c) => c.classList.contains('is-selected'));
            const next = cards[Math.max(0, Math.min(cards.length - 1, cur + (e.key === 'j' ? 1 : -1)))];
            e.preventDefault(); next.click(); next.scrollIntoView({ block: 'nearest' });
        });
    }
}

function bulkBar(v: HTMLElement): void {
    const picked = () => [...v.querySelectorAll<HTMLInputElement>('.ws-pick:checked')].map((cb) => cb.closest<HTMLElement>('.signal-mention-card, li.mention-card')!).filter(Boolean);
    let tb = document.querySelector<HTMLElement>('.bulkbar');
    if (!tb) {
        tb = document.createElement('div'); tb.className = 'bulkbar'; tb.setAttribute('role', 'toolbar'); tb.setAttribute('aria-label', 'Actions for selected stories'); tb.hidden = true;
        const n = document.createElement('strong'); n.className = 'bulkbar__n';
        const sent = document.createElement('select'); sent.className = 'select select-bordered'; sent.setAttribute('aria-label', 'Set sentiment');
        ['Set sentiment…', 'Positive', 'Neutral', 'Negative'].forEach((o, i) => { const op = document.createElement('option'); op.value = i ? o : ''; op.textContent = o; sent.appendChild(op); });
        const mk = (label: string, fn: () => void) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-outline'; b.textContent = label; b.addEventListener('click', fn); return b; };
        const rows = () => picked().map((c) => {
            const a = c.querySelector<HTMLAnchorElement>('.mention-card__content a');
            return { title: (a?.textContent || '').trim(), url: a?.href || '', source: (c.querySelector('.mention-card__source')?.textContent || '').replace(/\s+/g, ' ').trim(), sentiment: (c.querySelector('.sentiment-tag')?.textContent || '').trim() };
        });
        const download = (name: string, type: string, text: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
        const csvCell = (s: string) => '"' + s.replace(/"/g, '""') + '"';
        const csv = mk('Export CSV', () => download('prvail-brief.csv', 'text/csv', ['Headline,Source,Sentiment,Link', ...rows().map((r) => [r.title, r.source, r.sentiment, r.url].map(csvCell).join(','))].join('\n')));
        const md = mk('Export Markdown', () => download('prvail-brief.md', 'text/markdown', '# Coverage brief\n\n' + rows().map((r) => '- [' + r.title + '](' + r.url + ') (' + r.source + (r.sentiment ? ', ' + r.sentiment : '') + ')').join('\n') + '\n\nSentiment tags are AI estimates unless marked as checked.\n'));
        const clear = mk('Clear selection', () => { v.querySelectorAll<HTMLInputElement>('.ws-pick:checked').forEach((cb) => { cb.checked = false; }); bulkBar(v); });
        sent.addEventListener('change', async () => {
            const value = sent.value; if (!value) return; sent.disabled = true;
            for (const c of picked()) {
                const sel = c.querySelector<HTMLSelectElement>('select[data-review]'); if (!sel) continue;
                try { await fetch('/api/tag-reviews', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' }, body: JSON.stringify({ kind: sel.dataset.kind, itemId: sel.dataset.review, field: 'sentiment', value }) }); } catch { /* the next one is tried */ }
            }
            sent.value = ''; sent.disabled = false;
            v.querySelector<HTMLSelectElement>('#feed-filter-risk')?.dispatchEvent(new Event('change', { bubbles: true }));
        });
        tb.append(n, sent, csv, md, clear); document.body.appendChild(tb);
    }
    const k = picked().length;
    tb.hidden = !k || v.classList.contains('view-hidden');
    const n = tb.querySelector('.bulkbar__n'); if (n) n.textContent = k + ' selected';
}


/** Which language a headline is written in: a character and word heuristic, so an estimate. */
function langOf(t: string): 'en' | 'ms' | 'zh' | 'ta' {
    if (/[\u4e00-\u9fff]/.test(t)) return 'zh';
    if (/[\u0b80-\u0bff]/.test(t)) return 'ta';
    return ((t.toLowerCase().match(/\b(yang|dan|untuk|dengan|akan|pada|ini|itu|dalam|daripada|kepada|kerajaan|tidak|bagi|oleh)\b/g) || []).length >= 2) ? 'ms' : 'en';
}
let feedLang = '';
/** Monitor's left rail: sentiment, language and sector facets, and the saved views. Each facet drives the filter it names. */
function facetRail(v: HTMLElement): void {
    const split = v.querySelector<HTMLElement>('.feed-split'), list = v.querySelector<HTMLElement>('#intel-feed-list');
    if (!split || !list) return;
    let rail = split.querySelector<HTMLElement>('.feed-rail');
    if (!rail) { rail = document.createElement('nav'); rail.className = 'feed-rail'; rail.setAttribute('aria-label', 'Facets'); split.prepend(rail); }
    const sentSel = v.querySelector<HTMLSelectElement>('#feed-filter-sentiment'), secSel = v.querySelector<HTMLSelectElement>('#feed-filter-sector');
    const sig = [sentSel?.value, secSel?.value, feedLang, JSON.stringify(loadViews()), secSel?.options.length].join('|');
    if (rail.dataset.sig !== sig) {
        rail.dataset.sig = sig; rail.replaceChildren();
        const group = (title: string, items: { label: string; on: boolean; go: () => void }[]) => {
            const h = document.createElement('h4'); h.textContent = title; rail!.appendChild(h);
            const ul = document.createElement('div'); ul.className = 'feed-rail__group'; ul.setAttribute('role', 'group'); ul.setAttribute('aria-label', title);
            items.forEach((i) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'feed-rail__item'; b.textContent = i.label; b.setAttribute('aria-pressed', String(i.on)); b.addEventListener('click', i.go); ul.appendChild(b); });
            rail!.appendChild(ul);
        };
        const drive = (s: HTMLSelectElement | null, value: string) => { if (!s) return; s.value = s.value === value ? '' : value; s.dispatchEvent(new Event('change', { bubbles: true })); };
        const views = loadViews();
        if (views.length) group('Saved views', views.map((sv) => ({ label: sv.name, on: false, go: () => FEED_FILTERS.forEach((id) => { const s = v.querySelector<HTMLSelectElement>('#' + id); if (s) { s.value = sv.v[id] || ''; s.dispatchEvent(new Event('change', { bubbles: true })); } }) })));
        group('Sentiment', ['Positive', 'Neutral', 'Negative'].map((x) => ({ label: x, on: sentSel?.value === x, go: () => drive(sentSel, x) })));
        group('Language (estimated)', ([['en', 'EN'], ['ms', 'BM'], ['zh', '中文'], ['ta', 'தமிழ்']] as const).map(([k, l]) => ({ label: l, on: feedLang === k, go: () => { feedLang = feedLang === k ? '' : k; facetRail(v); } })));
        if (secSel) group('Top sectors', [...secSel.options].filter((o) => o.value).slice(0, 10).map((o) => ({ label: o.textContent || o.value, on: secSel.value === o.value, go: () => drive(secSel, o.value) })));
    }
    // the language facet narrows what is already listed
    list.querySelectorAll<HTMLElement>('.signal-mention-card').forEach((c) => {
        const t = c.querySelector('.mention-card__content')?.textContent || '';
        offIf(c, !!feedLang && !!t && langOf(t) !== feedLang);
    });
}

/** Client Coverage: the same checkboxes and bulk bar as Monitor, over its mentions. */
function coverageSelect(v: HTMLElement): void {
    v.querySelectorAll<HTMLElement>('#cc-mentions > li.mention-card').forEach((li) => {
        if (li.querySelector('.ws-pick')) return;
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.className = 'ws-pick'; cb.setAttribute('aria-label', 'Select this mention');
        cb.addEventListener('change', () => bulkBar(v)); li.prepend(cb);
    });
    bulkBar(v);
}

/** The AMEC Integrated Evaluation Framework as AMEC's template lays it out: Preparation (align objectives, then audience and strategy) above Implementation
 *  (activity, outputs, out-takes, outcomes, impact), with Measurement & insights feeding back. Outputs are measured by the platform; the other stages are entered. */
function iefFrame(v: HTMLElement): void {
    const board = v.querySelector<HTMLElement>('.amec-board');
    if (!board || v.querySelector('.ief-prep')) return;
    const el = (tag: string, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
    const go = (label: string, view: string) => { const b = el('button', 'btn btn-outline', label) as HTMLButtonElement; b.type = 'button'; b.addEventListener('click', () => (document.querySelector('[data-view="' + view + '"]') as HTMLElement | null)?.click()); return b; };
    // Preparation: align objectives
    const prep = el('section', 'ief-prep'); prep.setAttribute('aria-label', 'Preparation: align objectives');
    prep.appendChild(el('h3', 'ief-band', 'Preparation: align objectives'));
    const row = el('div', 'ief-row');
    const tiles: [string, string, string, string][] = [
        ['Organisational objectives', 'What the organisation needs to achieve. Communication has to contribute to these.', '', ''],
        ['Communications objectives', 'Specific, measurable, with a target and a date. Set before the work starts and reviewed as it runs.', 'Open Objectives', 'measure-objectives-view'],
        ['Target audience', 'Each article is tagged with the stakeholder audience it concerns. Enter audience research under Out-takes and Outcomes.', 'See audiences in the feed', 'signal-feed-view'],
        ['Strategy, targets and other inputs', 'Plan, set targets and record what you put in: budget, staff time. Enter these under Inputs.', '', ''],
    ];
    for (const [title, text, label, view] of tiles) {
        const t = el('div', 'ief-tile'); t.appendChild(el('strong', '', title)); t.appendChild(el('p', 'text-secondary', text)); if (label) t.appendChild(go(label, view)); row.appendChild(t);
    }
    prep.appendChild(row);
    board.before(prep, el('h3', 'ief-band', 'Implementation: activity, outputs, out-takes, outcomes and impact'));
    // Outputs: measured by the platform, never entered
    const acts = [...board.querySelectorAll<HTMLElement>('.amec-stage')].find((c) => /did|activit/i.test(c.querySelector('h3')?.textContent || ''));
    const out = el('div', 'card amec-stage amec-stage--measured'); const ob = el('div', 'card-body');
    ob.appendChild(el('h3', '', 'What was published (outputs)')); ob.appendChild(el('span', 'ep-badge ep-badge--verified', 'Measured'));
    const figure = el('p', 'ief-figure', '…'); const sub = el('p', 'text-secondary', 'Articles and posts that appeared. This is coverage, not results.');
    ob.append(figure, sub, go('Open coverage', 'client-coverage-view')); out.appendChild(ob);
    if (acts) acts.after(out); else board.appendChild(out);
    fetch('/api/report?days=90', { credentials: 'same-origin' }).then((r) => r.json()).then((d) => { figure.textContent = (d.dataQuality?.total ?? 0) + ' articles in the last 90 days'; }).catch(() => { figure.textContent = 'Not available right now'; });
    // Balance of what has been entered, and the learning step
    const foot = el('section', 'ief-foot'); foot.setAttribute('aria-label', 'Measurement and insights');
    foot.appendChild(el('h3', 'ief-band', 'Measurement & insights: learn, then plan the next round'));
    const notes = el('ul', 'ief-notes'); notes.setAttribute('role', 'status');
    foot.append(notes, el('p', 'text-secondary', 'After each report, write down what you will change in the next plan. Measurement is only worth doing if it ends in a decision (AMEC Barcelona Principles V4.0; Macnamara, MEL Manual, 2024).'), el('p', 'text-secondary ief-contrib', CONTRIBUTION_NOTE));
    board.after(foot);
    const clientId = new URLSearchParams(location.search).get('clientId');
    fetch('/api/indicators' + (clientId ? '?clientId=' + encodeURIComponent(clientId) : ''), { credentials: 'same-origin' }).then((r) => r.json()).then((d) => {
        const counts: Record<string, number> = {}; for (const i of d.indicators || []) counts[i.stage] = (counts[i.stage] || 0) + 1;
        for (const n of balanceCheck(counts).notes) notes.appendChild(el('li', '', n));
        if (!notes.children.length) notes.appendChild(el('li', 'text-secondary', 'Balance looks reasonable: there are outcome and impact measures, and not too many.'));
    }).catch(() => { /* the balance check is a hint; the board still works without it */ });
}

/** Verify: an evidence log under a claim check. Notes, sources and file hashes are added and never edited; a file's hash is worked out in the browser and the file is not uploaded. */
async function sha256File(f: File): Promise<string> { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join(''); }
function evidenceLog(v: HTMLElement): void {
    const res = v.querySelector<HTMLElement>('.vf-result[data-claim-id]');
    const id = res?.dataset.claimId;
    if (!res || !id || res.querySelector('.ev-log')) return;
    const box = document.createElement('section'); box.className = 'ev-log'; box.setAttribute('aria-label', 'Evidence log');
    const h = document.createElement('h4'); h.textContent = 'Evidence log';
    const hint = document.createElement('p'); hint.className = 'text-secondary'; hint.textContent = 'Record what you found: a note, a source, or a file. Entries cannot be edited or removed. A file hash identifies a file; it does not prove where it came from.';
    const list = document.createElement('ul'); list.className = 'dash-list ev-log__list';
    const kind = document.createElement('select'); kind.className = 'select select-bordered'; kind.setAttribute('aria-label', 'Kind of evidence');
    for (const [val, label] of [['note', 'Note'], ['source', 'Source link'], ['file', 'File (hash only)']]) { const o = document.createElement('option'); o.value = val; o.textContent = label; kind.appendChild(o); }
    const text = document.createElement('input'); text.className = 'input input-bordered'; text.placeholder = 'What you found, or the link'; text.maxLength = 2000; text.setAttribute('aria-label', 'Evidence text or link');
    const file = document.createElement('input'); file.type = 'file'; file.hidden = true; file.setAttribute('aria-label', 'File to hash');
    const add = document.createElement('button'); add.type = 'button'; add.className = 'btn btn-primary'; add.textContent = 'Add to the log';
    const msg = document.createElement('p'); msg.setAttribute('role', 'status'); msg.className = 'text-secondary';
    kind.addEventListener('change', () => { file.hidden = kind.value !== 'file'; text.hidden = kind.value === 'file'; });
    const api = async (url: string, init?: RequestInit) => { const r = await fetch(url, { credentials: 'same-origin', ...init, headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' } }); const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Could not save.'); return d; };
    const load = async () => {
        try {
            const d = await api('/api/evidence?kind=claim&id=' + encodeURIComponent(id));
            list.replaceChildren();
            if (!d.entries.length) { const li = document.createElement('li'); li.className = 'text-secondary'; li.textContent = 'Nothing recorded yet.'; list.appendChild(li); }
            for (const e of d.entries) {
                const li = document.createElement('li');
                const line = document.createElement('div');
                line.textContent = e.kind === 'file' ? 'File ' + (e.filename || '') + ' · SHA-256 ' + String(e.sha256).slice(0, 16) + '…' : (e.text || e.url || '');
                if (e.url && e.kind !== 'file') { const a = document.createElement('a'); a.href = e.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = e.text && e.text !== e.url ? ' Open ↗' : ''; line.appendChild(a); }
                const meta = document.createElement('div'); meta.className = 'text-secondary'; meta.textContent = [e.kind, e.authorName, new Date(e.createdAt * 1000).toLocaleString('en-GB')].filter(Boolean).join(' · ');
                li.append(line, meta); list.appendChild(li);
            }
        } catch (e: any) { msg.textContent = e.message; }
    };
    add.addEventListener('click', async () => {
        msg.textContent = '';
        try {
            const body: Record<string, string> = { subjectKind: 'claim', subjectId: id, kind: kind.value };
            if (kind.value === 'file') { const f = file.files?.[0]; if (!f) throw new Error('Choose the file.'); body.filename = f.name; body.sha256 = await sha256File(f); }
            else if (kind.value === 'source') { body.url = text.value; body.text = text.value; } else body.text = text.value;
            await api('/api/evidence', { method: 'POST', body: JSON.stringify(body) });
            text.value = ''; file.value = ''; await load();
        } catch (e: any) { msg.textContent = e.message; }
    });
    const form = document.createElement('div'); form.className = 'ev-log__form'; form.append(kind, text, file, add);
    box.append(h, hint, list, form, msg);
    (res.querySelector('.card-body') || res).appendChild(box);
    void load();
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
    'signal-feed-view': (v) => { monitorWorkspace(v); facetRail(v); },
    'client-coverage-view': (v) => { coverageSelect(v); },
    'team-members-view': (v) => {
        const q = (sel: string) => v.querySelector<HTMLElement>(sel);
        tabs(v, [
            { label: 'General & Plan', nodes: [q('#team-org'), q('#team-plan'), q('#team-spikes'), q('#team-privacy')] },
            { label: 'Team & Access', nodes: [byHeading(v, /^Invite someone/), byHeading(v, /^Members \(/), byHeading(v, /^Pending invitations/), q('#team-access'), q('#team-trials')] },
            { label: 'Security & Sessions', nodes: [q('#team-mfa'), q('#team-sessions'), q('#team-keys')] },
            { label: 'Audit Log', nodes: [q('#team-audit')] },
        ]);
    },
    'workspace-workflow-view': (v) => {
        const task = byHeading(v, /^New task/), camp = byHeading(v, /^New campaign/), appr = byHeading(v, /^Request approval/);
        if (task && !task.classList.contains('ws-drawer')) drawer(v, task, '+ New Task', true);
        if (camp && !camp.classList.contains('ws-drawer')) drawer(v, camp, 'New Campaign');
        if (appr && !appr.classList.contains('ws-drawer')) drawer(v, appr, 'Request Approval');
    },
    'veritas-claim-view': (v) => {
        split(v, [v.querySelector<HTMLElement>(':scope > .card')], [v.querySelector<HTMLElement>('#claim-results')], 'ws-split--45');
        evidenceLog(v);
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
        ], { remember: 'nrTab', start: v.dataset.nrSetup === '1' ? 2 : 0 }); // a newsroom with no address opens on its settings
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
        if (v.querySelector('.amec-board')) { iefFrame(v); return; }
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
        iefFrame(v);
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
    for (const id of ['nusapulse-map-view', 'dashboard-overview-view']) {
        const view = root.getElementById(id);
        if (!view || view.dataset.wsWired === '1') continue;
        view.dataset.wsWired = '1';
        let queued = false;
        new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; tidy(view); }); } }).observe(view, { childList: true, subtree: true });
        tidy(view);
    }
}
