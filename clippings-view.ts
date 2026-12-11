// Monitor: Clippings. A library of print, TV, radio, video, audio, social and web clippings per client, with a highlight cutter that trims a video or
// audio file in the browser. Built with DOM calls, not markup strings. Audience figures are entered by people and name their source; sentiment is set
// by a person; a summary copied from a transcript is an AI estimate and says so. A clipping can open a Verify case file.
import { mediaPreview, videoFor } from './media-preview';

const KINDS: [string, string][] = [['print', 'Print'], ['tv', 'TV'], ['radio', 'Radio'], ['video', 'Video'], ['audio', 'Audio'], ['social', 'Social'], ['web', 'Web'], ['other', 'Other']];
const LANGS: [string, string][] = [['unknown', 'Not sure'], ['en', 'English'], ['ms', 'Bahasa Malaysia'], ['zh', '中文'], ['ta', 'தமிழ்'], ['mixed', 'Mixed']];
const SENT: [string, string][] = [['', 'Not set'], ['Positive', 'Positive'], ['Neutral', 'Neutral'], ['Negative', 'Negative']];

const api = async (url: string, method = 'GET', body?: unknown) => {
    const res = await fetch(url, { method, credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong (HTTP ' + res.status + ').');
    return data;
};
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const select = (opts: [string, string][], value = '') => { const s = el('select', 'select select-bordered'); for (const [v, l] of opts) { const o = el('option', '', l); o.value = v; s.appendChild(o); } s.value = value; return s; };
const field = (label: string, input: HTMLElement) => { const f = el('div', 'form-control'); f.append(el('label', '', label), input); return f; };
const inp = (value = '', max = 200, ph = '', type = 'text') => { const i = el('input', 'input input-bordered w-full'); i.type = type; i.value = value; i.maxLength = max; i.placeholder = ph; return i; };
const label = (list: [string, string][], v: string) => list.find((x) => x[0] === v)?.[1] || v;
const mmss = (s: number | null | undefined) => (s == null ? '' : Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'));
const num = (n: number) => n.toLocaleString('en-GB');
async function sha256(f: Blob): Promise<string> { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join(''); }

/** Cuts [start, end] seconds out of a media element by playing it through a recorder. The file stays in the browser. Returns a WebM blob. */
async function cutSegment(video: HTMLVideoElement, start: number, end: number, tick: (t: number) => void): Promise<Blob> {
    const stream: MediaStream | undefined = (video as any).captureStream ? (video as any).captureStream() : (video as any).mozCaptureStream?.();
    if (!stream || typeof MediaRecorder === 'undefined') throw new Error('This browser cannot cut clips. Use Chrome, Edge or Firefox on a computer.');
    const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); const chunks: BlobPart[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    video.pause(); video.currentTime = start;
    await new Promise<void>((ok) => { const f = () => { video.removeEventListener('seeked', f); ok(); }; video.addEventListener('seeked', f); });
    const stopped = new Promise<void>((ok) => { rec.onstop = () => ok(); });
    rec.start(250); await video.play();
    await new Promise<void>((ok) => { const iv = setInterval(() => { tick(video.currentTime); if (video.currentTime >= end || video.ended || video.paused) { clearInterval(iv); ok(); } }, 100); });
    video.pause(); rec.stop(); await stopped;
    return new Blob(chunks, { type: rec.mimeType || 'video/webm' });
}

export async function renderClippingsView(container: HTMLElement, clients: { id: string; name: string }[]): Promise<void> {
    container.replaceChildren();
    const head = el('div', 'view-header'); const hd = el('div');
    hd.append(el('h2', '', 'Clippings'), el('p', 'text-secondary', 'Print, TV, radio, video, audio, social and web clippings for each client, in one place.'));
    const how = el('details', 'view-how');
    how.append(el('summary', '', 'How this works'), el('p', 'text-secondary', 'Audience figures are entered by your team and each names its source. Sentiment is set by a person. A summary copied from a transcript is an AI estimate. Links are recorded, not fetched.'));
    hd.appendChild(how);
    const hb = el('div', 'ws-actions');
    const csv = el('a', 'btn btn-outline', 'Export CSV'); csv.href = '/api/clippings?format=csv'; csv.setAttribute('download', '');
    head.append(hd, hb);
    const strip = el('div', 'cl-strip'); strip.setAttribute('role', 'status');
    const bar = el('div', 'cl-bar');
    const search = inp('', 120, 'Search: a b, a OR b, "a phrase", -word', 'search'); search.setAttribute('aria-label', 'Search clippings');
    const kind = select([['', 'All kinds'], ...KINDS]), sent = select([['', 'Any sentiment'], ['Positive', 'Positive'], ['Neutral', 'Neutral'], ['Negative', 'Negative']]);
    const who = select([['', 'All clients'], ...clients.map((c) => [c.id, c.name] as [string, string])]);
    const from = inp('', 10, '', 'date'), to = inp('', 10, '', 'date'); from.setAttribute('aria-label', 'From date'); to.setAttribute('aria-label', 'To date');
    bar.append(search, kind, sent, who, from, to);
    const layout = el('div', 'cs-layout'); const left = el('div', 'cs-list card'); const right = el('div', 'cs-detail');
    layout.append(left, right);
    container.append(head, strip, bar, layout);
    let current: string | null = null;

    const msg = (host: HTMLElement, text: string, bad = false) => { let m = host.querySelector<HTMLElement>('.cs-msg'); if (!m) { m = el('p', 'cs-msg'); m.setAttribute('role', 'status'); host.appendChild(m); } m.className = 'cs-msg ' + (bad ? 'error-message' : 'text-secondary'); m.textContent = text; };
    const qs = () => { const p = new URLSearchParams(); if (search.value.trim()) p.set('q', search.value.trim()); if (kind.value) p.set('kind', kind.value); if (sent.value) p.set('sentiment', sent.value); if (who.value) p.set('clientId', who.value); if (from.value) p.set('from', from.value); if (to.value) p.set('to', to.value); return p.toString(); };
    let timer = 0; const refilter = () => { clearTimeout(timer); timer = window.setTimeout(() => { void loadList(); }, 250); };
    for (const c of [search, kind, sent, who, from, to]) c.addEventListener(c === search ? 'input' : 'change', refilter);
    csv.addEventListener('click', () => { csv.href = '/api/clippings?format=csv' + (qs() ? '&' + qs() : ''); });

    // ---- form (new or edit) ----
    const form = (c: any | null, preset: Record<string, any>, done: (id: string) => void) => {
        const box = el('div', 'card'); const b = el('div', 'card-body'); box.appendChild(b);
        b.appendChild(el('h3', '', c ? 'Edit the clipping' : 'New clipping'));
        const v = (k: string, d: any = '') => (c ? (c[k] ?? d) : (preset[k] ?? d));
        const k = select(KINDS, v('kind', 'web')), title = inp(v('title'), 200, 'A short name for the clipping'), outlet = inp(v('outlet'), 150, 'Outlet or station'), prog = inp(v('programme'), 150, 'TV or radio: programme or slot'), sec = inp(v('section'), 100, 'Print: page, section or supplement');
        const aired = inp(String(v('airedAt')).slice(0, 16), 25, 'e.g. 2026-12-02 or 2026-12-02T21:00'), dur = inp(v('durationSec', ''), 6, 'Seconds', 'number'), lang = select(LANGS, v('language', 'unknown')), url = inp(v('url'), 1000, 'https://');
        const fig = inp(v('audienceFigure', ''), 12, 'Circulation, viewers or listeners', 'number'), figSrc = inp(v('audienceSource'), 200, 'Where that number came from (needed with a figure)');
        const cl = select([['', 'No client'], ...clients.map((x) => [x.id, x.name] as [string, string])], v('clientId', '')), sn = select(SENT, v('sentiment', ''));
        const notes = el('textarea', 'textarea textarea-bordered w-full'); notes.rows = 3; notes.maxLength = 2000; notes.value = v('notes'); notes.placeholder = 'Notes';
        const hash = v('fileSha256'), fileName = v('fileName');
        const grid = el('div', 'cmp-fields');
        const progF = field('Programme or slot', prog), secF = field('Page or section', sec);
        grid.append(field('Kind', k), field('Title', title), field('Outlet', outlet), progF, secF, field('Aired or published', aired), field('Duration (seconds)', dur), field('Language', lang), field('Link (recorded, not fetched)', url), field('Audience figure (entered)', fig), field('Source of that figure', figSrc), field('Client', cl), field('Sentiment (you set this)', sn));
        const sync = () => { progF.hidden = !['tv', 'radio', 'video', 'audio'].includes(k.value); secF.hidden = k.value !== 'print'; };
        k.addEventListener('change', sync); sync();
        const save = el('button', 'btn btn-primary', c ? 'Save changes' : 'Add to the library'); save.type = 'button';
        b.append(grid, field('Notes', notes), save);
        if (hash) b.appendChild(el('p', 'text-secondary', 'File ' + (fileName || '') + ' · SHA-256 ' + String(hash).slice(0, 16) + '…'));
        save.addEventListener('click', async () => {
            try {
                const body: Record<string, any> = { kind: k.value, title: title.value, outlet: outlet.value, programme: prog.value, section: sec.value, airedAt: aired.value, durationSec: dur.value, language: lang.value, url: url.value, audienceFigure: fig.value, audienceSource: figSrc.value, clientId: cl.value, sentiment: sn.value, notes: notes.value };
                if (hash) { body.fileSha256 = hash; body.fileName = fileName; }
                if (c) { await api('/api/clippings?id=' + encodeURIComponent(c.id), 'PATCH', body); done(c.id); }
                else { const r = await api('/api/clippings', 'POST', body); done(r.id); }
            } catch (e: any) { msg(b, e.message, true); }
        });
        return box;
    };

    // ---- from a transcript ----
    const fromTranscript = async () => {
        right.replaceChildren();
        const box = el('div', 'card'); const b = el('div', 'card-body'); box.appendChild(b);
        b.appendChild(el('h3', '', 'From an audio or video transcript'));
        b.appendChild(el('p', 'text-secondary', 'Choose a clip you already uploaded in Audio Coverage. Its station, language, length and AI summary (an estimate) come with it.'));
        const pick = select([['', 'Loading…']]); const go = el('button', 'btn btn-primary', 'Add as a clipping'); go.type = 'button';
        b.append(field('Transcript', pick), go);
        try {
            const d = await api('/api/audio');
            pick.replaceChildren(); const o0 = el('option', '', d.transcripts.length ? 'Choose one' : 'No uploaded clips yet'); o0.value = ''; pick.appendChild(o0);
            for (const t of d.transcripts) { const o = el('option', '', `${t.source} · ${t.kind === 'video' ? 'video' : 'audio'} · ${mmss(t.durationSec)} · ${t.mentions} mentions`); o.value = t.id; pick.appendChild(o); }
        } catch (e: any) { msg(b, e.message, true); }
        go.addEventListener('click', async () => { if (!pick.value) { msg(b, 'Choose a clip first.', true); return; } try { const r = await api('/api/clippings?fromTranscript=' + encodeURIComponent(pick.value), 'POST', {}); current = r.id; await loadList(); await loadDetail(); } catch (e: any) { msg(b, e.message, true); } });
        right.appendChild(box);
    };

    // ---- the highlight cutter ----
    const cutter = (prefill?: { start?: number; end?: number }) => {
        right.replaceChildren();
        const box = el('div', 'card'); const b = el('div', 'card-body'); box.appendChild(b);
        b.appendChild(el('h3', '', 'Cut a highlight'));
        b.appendChild(el('p', 'text-secondary', 'Choose a video or audio file on this computer, set where the highlight starts and ends, and download the short clip. The file stays in your browser and is not uploaded. The cut is recorded in real time, so a 30-second highlight takes 30 seconds, and it is saved as WebM.'));
        const file = el('input'); file.type = 'file'; file.accept = 'video/*,audio/*';
        const video = el('video', 'cl-video'); video.controls = true; video.hidden = true; video.setAttribute('playsinline', '');
        const start = inp(String(prefill?.start ?? 0), 8, '', 'number'), end = inp(String(prefill?.end ?? ''), 8, '', 'number'); start.step = end.step = '0.1'; start.min = end.min = '0';
        const setStart = el('button', 'btn btn-outline', 'Start here'), setEnd = el('button', 'btn btn-outline', 'End here'); setStart.type = setEnd.type = 'button';
        const cutBtn = el('button', 'btn btn-primary', 'Cut and download'); cutBtn.type = 'button';
        const prog = el('p', 'text-secondary'); prog.setAttribute('role', 'status');
        const grid = el('div', 'cmp-fields'); grid.append(field('Start (seconds)', start), field('End (seconds)', end));
        b.append(field('File', file), video, grid, setStart, ' ', setEnd, ' ', cutBtn, prog);
        let source: File | null = null;
        file.addEventListener('change', () => { source = file.files?.[0] || null; if (!source) return; video.src = URL.createObjectURL(source); video.hidden = false; video.addEventListener('loadedmetadata', () => { if (!end.value) end.value = String(Math.round(video.duration * 10) / 10); }, { once: true }); });
        setStart.addEventListener('click', () => { start.value = (Math.round(video.currentTime * 10) / 10).toString(); });
        setEnd.addEventListener('click', () => { end.value = (Math.round(video.currentTime * 10) / 10).toString(); });
        cutBtn.addEventListener('click', async () => {
            if (!source) { prog.textContent = 'Choose a file first.'; return; }
            const s = Number(start.value), e = Number(end.value);
            if (!(e > s) || s < 0 || e - s > 600) { prog.textContent = 'Set an end after the start. A highlight can be up to 10 minutes.'; return; }
            cutBtn.disabled = true; prog.textContent = 'Cutting… ' + Math.round(e - s) + ' seconds.';
            try {
                const blob = await cutSegment(video, s, e, (t) => { prog.textContent = 'Cutting… ' + Math.max(0, Math.round(e - t)) + ' s left'; });
                const a = el('a'); a.href = URL.createObjectURL(blob); a.download = (source.name.replace(/\.[^.]+$/, '') || 'clip') + `-${Math.round(s)}-${Math.round(e)}.webm`; document.body.appendChild(a); a.click(); a.remove();
                const orig = await sha256(source);
                prog.textContent = 'Done. The clip was downloaded.';
                const log = el('button', 'btn btn-outline', 'Log the original as a clipping'); log.type = 'button';
                log.addEventListener('click', () => { right.replaceChildren(form(null, { kind: source!.type.startsWith('audio') ? 'audio' : 'video', title: source!.name.replace(/\.[^.]+$/, ''), fileName: source!.name, fileSha256: orig, durationSec: Math.round(video.duration) || '', notes: `Highlight ${mmss(s)} to ${mmss(e)} cut in the browser.` }, async (id) => { current = id; await loadList(); await loadDetail(); })); });
                prog.appendChild(document.createTextNode(' ')); prog.appendChild(log);
            } catch (err: any) { prog.textContent = err.message; }
            cutBtn.disabled = false;
        });
        right.appendChild(box);
    };

    // ---- list ----
    const loadList = async () => {
        left.replaceChildren(); const top = el('div', 'card-body pb-0');
        const add = el('button', 'btn btn-primary', 'New clipping'); add.type = 'button'; add.addEventListener('click', () => { current = null; right.replaceChildren(form(null, {}, async (id) => { current = id; await loadList(); await loadDetail(); })); });
        const tr = el('button', 'btn btn-outline', 'From a transcript'); tr.type = 'button'; tr.addEventListener('click', () => { void fromTranscript(); });
        const cut = el('button', 'btn btn-outline', 'Cut a highlight'); cut.type = 'button'; cut.addEventListener('click', () => cutter());
        top.append(add, ' ', tr, ' ', cut, ' ', csv); left.appendChild(top);
        const body = el('div', 'card-body');
        try {
            const d = await api('/api/clippings' + (qs() ? '?' + qs() : ''));
            strip.replaceChildren();
            const s = d.stats; const parts = [s.total + ' clippings', ...Object.entries(s.byKind).map(([k2, n]) => `${n} ${label(KINDS, k2).toLowerCase()}`), `${s.bySentiment.Positive} positive, ${s.bySentiment.Neutral} neutral, ${s.bySentiment.Negative} negative, ${s.bySentiment.Untagged} not set`];
            strip.appendChild(el('span', '', parts.join(' · ')));
            if (s.withAudience) strip.appendChild(el('span', 'text-secondary', ` · audience figures entered for ${s.withAudience}: up to ${num(s.enteredAudience)} (a ceiling: the same people can be counted twice)`));
            if (!d.clippings.length) body.appendChild(el('p', 'text-secondary', 'No clippings match. Add one, or bring in an audio or video clip you have already uploaded.'));
            for (const c of d.clippings) {
                const row = el('button', 'cs-row' + (c.id === current ? ' is-selected' : '')); row.type = 'button';
                const meta = [label(KINDS, c.kind), c.outlet, c.programme, c.airedAt ? String(c.airedAt).slice(0, 10) : '', c.clientName, c.createdByName === 'Auto-clip' ? 'Saved automatically' : ''].filter(Boolean).join(' · ');
                const badges = el('span', 'cl-badges');
                if (c.sentiment) badges.appendChild(el('span', 'sentiment-tag sentiment-tag--' + c.sentiment.toLowerCase(), c.sentiment));
                if (c.caseStatus) badges.appendChild(el('span', 'cs-badge cs-badge--' + c.caseStatus, 'Case: ' + c.caseStatus.replace('_', ' ')));
                row.append(el('strong', '', c.title), el('span', 'text-secondary', meta), badges);
                row.addEventListener('click', () => { current = c.id; void loadList(); void loadDetail(); });
                body.appendChild(row);
            }
        } catch (e: any) { body.appendChild(el('p', 'error-message', e.message)); }
        left.appendChild(body);
    };

    // ---- detail ----
    const loadDetail = async () => {
        if (!current) { if (!right.firstChild) right.appendChild(el('p', 'text-secondary', 'Choose a clipping, or add one.')); return; }
        let d: any;
        try { d = await api('/api/clippings?id=' + encodeURIComponent(current)); } catch (e: any) { right.replaceChildren(el('p', 'error-message', e.message)); return; }
        right.replaceChildren();
        const c = d.clipping;
        const card = el('div', 'card'); const b = el('div', 'card-body'); card.appendChild(b);
        const h = el('div', 'cs-title'); h.append(el('h3', '', c.title), el('span', 'cs-badge', label(KINDS, c.kind))); if (c.sentiment) h.appendChild(el('span', 'sentiment-tag sentiment-tag--' + c.sentiment.toLowerCase(), c.sentiment + (c.createdByName === 'Auto-clip' ? ' (AI estimate)' : ' (set by a person)'))); b.appendChild(h);
        b.appendChild(el('p', 'text-secondary', [c.outlet, c.programme, c.section, c.airedAt ? String(c.airedAt).replace('T', ' ').slice(0, 16) : '', c.durationSec ? mmss(c.durationSec) : '', label(LANGS, c.language), c.clientName, c.campaignName].filter(Boolean).join(' · ')));
        if (c.url) {
            b.appendChild(el('p', 'text-secondary', 'Link (recorded, not checked):'));
            b.appendChild(mediaPreview(c.url, c.title, c.outlet || ''));
            if (!videoFor(c.url)) { const p = el('p'); const a = el('a', '', 'Open the link'); a.href = c.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; p.appendChild(a); b.appendChild(p); }
        }
        if (c.audienceFigure) b.appendChild(el('p', '', `Audience figure: ${num(c.audienceFigure)} (entered by your team; source: ${c.audienceSource}). This is a stated figure, not a measurement of who saw it.`));
        if (c.aiSummary) { const s = el('div', 'cl-ai'); s.append(el('strong', '', 'Summary '), el('span', 'ep-badge ep-badge--estimate', 'AI estimate'), el('p', '', c.aiSummary)); if (c.aiTopics.length) s.appendChild(el('p', 'text-secondary', 'Topics: ' + c.aiTopics.join(', '))); b.appendChild(s); }
        if (c.fileSha256) b.appendChild(el('p', 'text-secondary', 'File ' + (c.fileName || '') + ' · SHA-256 ' + c.fileSha256.slice(0, 16) + '… (identifies the file; does not prove where it came from)'));
        if (c.notes) b.appendChild(el('p', '', c.notes));
        const actions = el('div', 'ws-actions-row');
        const edit = el('button', 'btn btn-outline', 'Edit'); edit.type = 'button'; edit.addEventListener('click', () => { right.replaceChildren(form(c, {}, async () => { await loadList(); await loadDetail(); })); });
        const cs = el('button', 'btn btn-outline', c.caseId ? 'Open its case file' : 'Open a case file'); cs.type = 'button';
        cs.addEventListener('click', async () => { try { if (!c.caseId) await api('/api/clippings?case=' + encodeURIComponent(c.id), 'POST', {}); (document.querySelector('[data-view="veritas-cases-view"]') as HTMLElement | null)?.click(); } catch (e: any) { msg(b, e.message, true); } });
        const del = el('button', 'btn btn-outline', 'Delete'); del.type = 'button';
        del.addEventListener('click', async () => { if (!window.confirm('Delete this clipping? This cannot be undone.')) return; try { await api('/api/clippings?id=' + encodeURIComponent(c.id), 'DELETE'); current = null; right.replaceChildren(); await loadList(); await loadDetail(); } catch (e: any) { msg(b, e.message, true); } });
        actions.append(edit, ' ', cs, ' ', del); b.appendChild(actions);
        right.appendChild(card);
        if (d.transcript) {
            const tc = el('div', 'card'); const tb = el('div', 'card-body'); tc.appendChild(tb);
            tb.appendChild(el('h3', '', 'Transcript'));
            tb.appendChild(el('p', 'text-secondary', 'Choose a passage to set it as the highlight to cut.'));
            const ul = el('ul', 'dash-list cl-segs');
            for (const s of d.transcript.segments) {
                const li = el('li'); const btn = el('button', 'link-button', mmss(s.start) + ' '); btn.type = 'button'; btn.addEventListener('click', () => cutter({ start: Math.max(0, Math.floor(s.start)), end: Math.ceil(s.end || s.start + 15) }));
                li.append(btn, document.createTextNode(String(s.text || ''))); ul.appendChild(li);
            }
            tb.appendChild(ul); right.appendChild(tc);
        }
    };

    await loadList(); await loadDetail();
}
