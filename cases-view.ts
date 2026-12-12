// Verify: Case Files. A piece of media (clipping, clip, post, image, document) put through a recorded review: its evidence, its assessment and
// the reasons. Built with DOM calls, not markup strings. The rules (an independent source before "corroborated" or "disputed") are enforced by the
// server; this screen shows its message. The platform records the references you give; it does not fetch them or prove where media came from.

import { consumeAttention } from './attention-bridge';
import { mediaPreview, videoFor } from './media-preview';

const TYPES: [string, string][] = [['print_clipping', 'Print clipping'], ['broadcast_clip', 'Broadcast clip'], ['web_article', 'Web article'], ['social_post', 'Social post'], ['image', 'Image'], ['video', 'Video'], ['audio', 'Audio'], ['document', 'Document'], ['other', 'Other']];
const LANGS: [string, string][] = [['unknown', 'Not sure'], ['en', 'English'], ['ms', 'Bahasa Malaysia'], ['zh', '中文'], ['ta', 'தமிழ்'], ['mixed', 'Mixed']];
const STATUS: [string, string][] = [['unverified', 'Unverified'], ['in_review', 'In review'], ['corroborated', 'Corroborated'], ['disputed', 'Disputed'], ['inconclusive', 'Inconclusive']];
const STRENGTH: [string, string][] = [['unassessed', 'Not assessed'], ['limited', 'Limited'], ['moderate', 'Moderate'], ['strong', 'Strong']];
const KINDS: [string, string, string][] = [
    ['source_capture', 'Source capture', 'The original reference or a note of how you captured it.'],
    ['independent_source', 'Independent source', 'A source with no link to the original, such as the outlet, the person quoted or an official record. Needs a link.'],
    ['metadata', 'Metadata', 'Dates, authorship or file details you read.'],
    ['reverse_search', 'Reverse search', 'What a reverse image or text search found.'],
    ['video_frame', 'Video frame', 'A note on a moment in a video, with its time.'],
    ['transcript', 'Transcript', 'What was said, as you transcribed it.'],
    ['visual_observation', 'Visual observation', 'What you can see, without drawing a conclusion.'],
    ['chain_of_custody', 'Chain of custody', 'Who held the file and when.'],
    ['file_integrity', 'File hash', 'A file you hold: its SHA-256 is worked out in your browser and the file is not uploaded.'],
    ['ai_observation', 'AI observation (estimate)', 'What an AI tool said. It is an estimate, not evidence of authenticity.'],
    ['other', 'Other', ''],
];

const api = async (url: string, method = 'GET', body?: unknown) => {
    const res = await fetch(url, { method, credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong (HTTP ' + res.status + ').');
    return data;
};
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const select = (opts: [string, string][], value = '') => { const s = el('select', 'select select-bordered w-full'); for (const [v, l] of opts) { const o = el('option', '', l); o.value = v; s.appendChild(o); } s.value = value || opts[0][0]; return s; };
const field = (label: string, input: HTMLElement) => { const f = el('div', 'form-control'); f.append(el('label', '', label), input); return f; };
const text = (value = '', max = 200, ph = '') => { const i = el('input', 'input input-bordered w-full'); i.type = 'text'; i.value = value; i.maxLength = max; i.placeholder = ph; return i; };
const area = (value = '', max = 2000, rows = 3) => { const t = el('textarea', 'textarea textarea-bordered w-full'); t.value = value; t.maxLength = max; t.rows = rows; return t; };
const when = (t?: number | null) => (t ? new Date(t * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const label = (list: [string, string][], v: string) => list.find((x) => x[0] === v)?.[1] || v;
const badge = (status: string) => el('span', 'cs-badge cs-badge--' + status, label(STATUS, status));
async function sha256(f: File): Promise<string> { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join(''); }

export async function renderCasesView(container: HTMLElement): Promise<void> {
    container.replaceChildren();
    const head = el('div', 'view-header'); const hd = el('div');
    hd.append(el('h2', '', 'Case Files'), el('p', 'text-secondary', 'What it claims, the evidence you gathered, and what you concluded and why.'));
    const how = el('details', 'view-how');
    how.append(el('summary', '', 'How this works'), el('p', 'text-secondary', 'A case can only be called corroborated or disputed once it has an independent source. This is a record of a review, not forensic authentication: links you give are recorded, not fetched, and a file hash identifies a file without proving where it came from.'));
    hd.appendChild(how);
    head.appendChild(hd);
    const layout = el('div', 'cs-layout'); const left = el('div', 'cs-list card'); const right = el('div', 'cs-detail');
    layout.append(left, right); container.append(head, layout);
    let current: string | null = null, filter = '';

    // If opened from Morning Attention, pre-fill a new case from the risk item.
    const pending = consumeAttention();
    const prefill = pending && pending.hint === 'case' && pending.title
        ? { title: pending.title.slice(0, 200), claimText: pending.meta && pending.meta.risk ? `Risk flag: ${pending.meta.risk}${pending.meta.riskConf ? ' (' + pending.meta.riskConf + '%)' : ''}. Review the original before concluding.` : '', sourceUrl: (pending.meta && pending.meta.url) || '' }
        : null;

    const showMsg = (host: HTMLElement, msg: string, bad = false) => { let m = host.querySelector<HTMLElement>('.cs-msg'); if (!m) { m = el('p', 'cs-msg'); m.setAttribute('role', 'status'); host.appendChild(m); } m.className = 'cs-msg ' + (bad ? 'error-message' : 'text-secondary'); m.textContent = msg; };

    const form = (c: any | null, onDone: (id: string) => void) => {
        const box = el('div', 'card'); const b = el('div', 'card-body'); box.appendChild(b);
        b.appendChild(el('h3', '', c ? 'Edit the case' : 'New case'));
        const title = text(c?.title || prefill?.title || '', 200, 'e.g. Photo of the flooded road in the Star, 12 Nov'), type = select(TYPES, c?.mediaType || (prefill ? 'web_article' : '')), lang = select(LANGS, c?.language);
        const sname = text(c?.sourceName || '', 150, 'Where it appeared'), surl = text(c?.sourceUrl || prefill?.sourceUrl || '', 1000, 'https://'), cap = text((c?.capturedAt || '').slice(0, 16), 25, 'When you captured it, e.g. 2026-12-02T10:30');
        const claim = area(c?.claimText || prefill?.claimText || '', 2000, 3), excerpt = area(c?.excerpt || '', 500, 2);
        const grid = el('div', 'cmp-fields'); grid.append(field('Title', title), field('Kind of media', type), field('Language', lang), field('Source name', sname), field('Source link (recorded, not fetched)', surl), field('Captured at (optional)', cap));
        const save = el('button', 'btn btn-primary', c ? 'Save changes' : 'Open the case'); save.type = 'button';
        b.append(grid, field('What it claims', claim), field('Excerpt (up to 500 characters)', excerpt), save);
        save.addEventListener('click', async () => {
            try {
                const body = { title: title.value, mediaType: type.value, language: lang.value, sourceName: sname.value, sourceUrl: surl.value, capturedAt: cap.value, claimText: claim.value, excerpt: excerpt.value };
                if (c) { await api('/api/cases?id=' + encodeURIComponent(c.id), 'PATCH', body); onDone(c.id); }
                else { const r = await api('/api/cases', 'POST', body); onDone(r.id); }
            } catch (e: any) { showMsg(b, e.message, true); }
        });
        return box;
    };

    const loadList = async () => {
        left.replaceChildren();
        const top = el('div', 'card-body pb-0'); const add = el('button', 'btn btn-primary', 'New case'); add.type = 'button';
        const sel = select([['', 'All'], ...STATUS], filter); sel.setAttribute('aria-label', 'Filter by status');
        sel.addEventListener('change', () => { filter = sel.value; void loadList(); });
        add.addEventListener('click', () => { right.replaceChildren(form(null, async (id) => { current = id; await loadList(); await loadDetail(); })); });
        top.append(add, ' ', sel); left.appendChild(top);
        const body = el('div', 'card-body');
        try {
            const d = await api('/api/cases' + (filter ? '?status=' + filter : ''));
            if (!d.cases.length) body.appendChild(el('p', 'text-secondary', filter ? 'No cases with that status.' : 'No cases yet. Open one for a clipping, a clip, a post, an image or a document you need to check.'));
            for (const c of d.cases) {
                const row = el('button', 'cs-row' + (c.id === current ? ' is-selected' : '')); row.type = 'button';
                const t = el('strong', '', c.title); const meta = el('span', 'text-secondary', label(TYPES, c.mediaType) + ' · ' + c.evidenceCount + ' evidence · ' + c.independentSources + ' independent');
                row.append(t, badge(c.status), meta);
                row.addEventListener('click', () => { current = c.id; void loadList(); void loadDetail(); });
                body.appendChild(row);
            }
        } catch (e: any) { body.appendChild(el('p', 'error-message', e.message)); }
        left.appendChild(body);
    };

    const loadDetail = async () => {
        right.replaceChildren();
        if (!current) {
            if (prefill) {
                right.appendChild(form(null, async (id) => { current = id; await loadList(); await loadDetail(); }));
                return;
            }
            right.appendChild(el('p', 'text-secondary', 'Choose a case, or open a new one.'));
            return;
        }
        let d: any;
        try { d = await api('/api/cases?id=' + encodeURIComponent(current)); } catch (e: any) { right.appendChild(el('p', 'error-message', e.message)); return; }
        const c = d.case;
        const card = el('div', 'card'); const b = el('div', 'card-body'); card.appendChild(b);
        const h = el('div', 'cs-title'); h.append(el('h3', '', c.title), badge(c.status), el('span', 'text-secondary', 'Evidence: ' + label(STRENGTH, c.evidenceStrength))); b.appendChild(h);
        b.appendChild(el('p', 'text-secondary', [label(TYPES, c.mediaType), label(LANGS, c.language), c.sourceName, c.capturedAt ? 'captured ' + c.capturedAt.replace('T', ' ').slice(0, 16) : '', 'opened by ' + (c.createdByName || 'someone') + ', ' + when(c.createdAt)].filter(Boolean).join(' · ')));
        if (c.sourceUrl) {
            b.appendChild(el('p', 'text-secondary', 'Source link (recorded, not checked):'));
            b.appendChild(mediaPreview(c.sourceUrl, c.title, c.sourceName || ''));
            if (!videoFor(c.sourceUrl)) { const p = el('p'); const a = el('a', '', 'Open the source'); a.href = c.sourceUrl; a.target = '_blank'; a.rel = 'noopener noreferrer'; p.appendChild(a); b.appendChild(p); }
        }
        if (c.claimText) { b.appendChild(el('h4', '', 'What it claims')); b.appendChild(el('blockquote', 'vf-claim', c.claimText)); }
        if (c.excerpt) { b.appendChild(el('h4', '', 'Excerpt')); b.appendChild(el('p', '', c.excerpt)); }
        const edit = el('button', 'btn btn-outline', 'Edit details'); edit.type = 'button';
        edit.addEventListener('click', () => { right.replaceChildren(form(c, async () => { await loadList(); await loadDetail(); })); });
        b.appendChild(edit);

        // evidence log
        const ev = el('div', 'card'); const eb = el('div', 'card-body'); ev.appendChild(eb);
        eb.appendChild(el('h3', '', 'Evidence log'));
        eb.appendChild(el('p', 'text-secondary', 'Entries are added and never edited or removed. Keep what you saw separate from what you conclude.'));
        const list = el('ul', 'dash-list');
        if (!d.entries.length) list.appendChild(el('li', 'text-secondary', 'Nothing recorded yet.'));
        for (const e of d.entries) {
            const li = el('li'); const line = el('div');
            line.append(el('strong', '', (KINDS.find((k) => k[0] === e.kind)?.[1] || e.kind) + ': '));
            line.append(e.kind === 'file_integrity' || e.kind === 'file' ? 'File ' + (e.filename || '') + ' · SHA-256 ' + String(e.sha256).slice(0, 16) + '…' : (e.text || ''));
            if (e.url) { const a = el('a', '', ' Open ↗'); a.href = e.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; line.appendChild(a); if (videoFor(e.url)) li.appendChild(mediaPreview(e.url, e.text || c.title, c.sourceName || '')); }
            li.append(line, el('div', 'text-secondary', [e.authorName, when(e.createdAt)].filter(Boolean).join(' · ')));
            list.appendChild(li);
        }
        eb.appendChild(list);
        const kind = select(KINDS.map((k) => [k[0], k[1]] as [string, string]), 'source_capture'), note = text('', 2000, 'What you found'), link = text('', 1000, 'Link (needed for an independent source)'), file = el('input'); file.type = 'file'; file.hidden = true;
        const hint = el('p', 'text-secondary', KINDS[0][2]);
        kind.addEventListener('change', () => { hint.textContent = KINDS.find((k) => k[0] === kind.value)?.[2] || ''; file.hidden = kind.value !== 'file_integrity'; note.placeholder = kind.value === 'file_integrity' ? 'What the file is (optional)' : 'What you found'; });
        const add = el('button', 'btn btn-primary', 'Add to the log'); add.type = 'button';
        const f = el('div', 'ev-log__form'); f.append(kind, note, link, file, add);
        eb.append(hint, f);
        add.addEventListener('click', async () => {
            try {
                const body: Record<string, string> = { subjectKind: 'case', subjectId: c.id, kind: kind.value, text: note.value, url: link.value };
                if (kind.value === 'file_integrity') { const fl = file.files?.[0]; if (!fl) throw new Error('Choose the file.'); body.filename = fl.name; body.sha256 = await sha256(fl); }
                await api('/api/evidence', 'POST', body); await loadList(); await loadDetail();
            } catch (e: any) { showMsg(eb, e.message, true); }
        });

        // assessment
        const as = el('div', 'card'); const ab = el('div', 'card-body'); as.appendChild(ab);
        ab.appendChild(el('h3', '', 'Assessment'));
        ab.appendChild(el('p', 'text-secondary', 'Corroborated or disputed needs at least one independent source above (this case has ' + c.independentSources + '), an assessed strength and a written conclusion. If you cannot get there, mark it inconclusive and say why.'));
        const status = select(STATUS, c.status), strength = select(STRENGTH, c.evidenceStrength), concl = area(c.conclusionNote || '', 2000, 3);
        const grid = el('div', 'cmp-fields'); grid.append(field('Status', status), field('How strong is the evidence?', strength));
        const save = el('button', 'btn btn-primary', 'Save assessment'); save.type = 'button';
        ab.append(grid, field('Conclusion: what was found and why', concl), save);
        if (c.reviewedAt) ab.appendChild(el('p', 'text-secondary', 'Last decided ' + when(c.reviewedAt) + '.'));
        save.addEventListener('click', async () => { try { await api('/api/cases?id=' + encodeURIComponent(c.id), 'PATCH', { status: status.value, evidenceStrength: strength.value, conclusionNote: concl.value }); await loadList(); await loadDetail(); } catch (e: any) { showMsg(ab, e.message, true); } });
        right.append(card, ev, as);
    };

    await loadList(); await loadDetail();
}
