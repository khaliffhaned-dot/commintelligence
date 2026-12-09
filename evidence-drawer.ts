// Evidence drawer: a right-hand panel (a full-screen sheet on a phone) that lists the exact stored headlines behind a number, without leaving the page.
// A KPI tile, a chart bar or a map state opens it. Every row links to the original article. Sentiment tags are AI estimates and say so.
import { decodeEntities } from './workspace-ui';

export interface EvidenceQuery { title: string; sector?: string; sentiment?: string; state?: string; source?: string; /** where "Open in Monitor" goes */ onMonitor?: () => void }

let panel: HTMLElement | null = null, backdrop: HTMLElement | null = null, lastFocus: HTMLElement | null = null, token = 0;

function ensure(): HTMLElement {
    if (panel) return panel;
    backdrop = document.createElement('div'); backdrop.className = 'evd-backdrop'; backdrop.hidden = true;
    panel = document.createElement('aside'); panel.className = 'evd'; panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', 'Evidence');
    document.body.append(backdrop, panel);
    backdrop.addEventListener('click', closeEvidence);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel && !panel.hidden) closeEvidence(); });
    return panel;
}

export function closeEvidence(): void {
    if (!panel || !backdrop) return;
    panel.hidden = true; backdrop.hidden = true; document.body.classList.remove('evd-open');
    lastFocus?.focus?.(); lastFocus = null;
}

export async function openEvidence(q: EvidenceQuery): Promise<void> {
    const p = ensure(); const mine = ++token; p.classList.remove('evd--narrow');
    lastFocus = document.activeElement as HTMLElement | null;
    p.replaceChildren();
    const head = document.createElement('header'); head.className = 'evd__head';
    const h = document.createElement('h3'); h.textContent = q.title;
    const x = document.createElement('button'); x.type = 'button'; x.className = 'btn btn-outline'; x.textContent = 'Close'; x.addEventListener('click', closeEvidence);
    head.append(h, x);
    const note = document.createElement('p'); note.className = 'evd__note text-secondary'; note.textContent = 'The stored headlines behind this number. Tags are AI estimates and can be wrong.';
    const body = document.createElement('div'); body.className = 'evd__body'; body.setAttribute('aria-live', 'polite'); body.textContent = 'Loading the headlines…';
    const foot = document.createElement('footer'); foot.className = 'evd__foot';
    if (q.onMonitor) { const m = document.createElement('button'); m.type = 'button'; m.className = 'btn btn-primary'; m.textContent = 'Open all in Monitor'; m.addEventListener('click', () => { closeEvidence(); q.onMonitor!(); }); foot.appendChild(m); }
    p.append(head, note, body, foot);
    p.hidden = false; backdrop!.hidden = false; document.body.classList.add('evd-open'); x.focus();
    try {
        const qs = new URLSearchParams({ limit: q.source ? '200' : '30' });
        if (q.sector) qs.set('sector', q.sector); if (q.sentiment) qs.set('sentiment', q.sentiment); if (q.state) qs.set('state', q.state);
        const res = await fetch('/api/feed?' + qs, { credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' } });
        const data = await res.json();
        if (mine !== token) return;
        let items: any[] = data.items || [];
        if (q.source) items = items.filter((i) => String(i.source) === q.source);
        body.replaceChildren();
        if (!items.length) { body.textContent = 'No stored headlines match this yet.'; return; }
        const count = document.createElement('p'); count.className = 'text-secondary'; count.textContent = items.length + ' headline' + (items.length === 1 ? '' : 's') + (items.length >= 30 && !q.source ? ' (the newest 30)' : ''); body.appendChild(count);
        const ul = document.createElement('ul'); ul.className = 'evd__list';
        items.slice(0, 40).forEach((i) => {
            const li = document.createElement('li');
            const a = document.createElement('a'); a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = decodeEntities(String(i.title || ''));
            a.href = /^https?:\/\//i.test(String(i.url || '')) ? String(i.url) : '#';
            const meta = document.createElement('div'); meta.className = 'text-secondary';
            const when = i.publishedAt ? new Date(Number(i.publishedAt) * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
            meta.textContent = [i.source, when, i.sector].filter(Boolean).join(' · ');
            li.append(a, meta);
            if (i.sentiment) { const t = document.createElement('span'); t.className = 'sentiment-tag sentiment-tag--' + String(i.sentiment).toLowerCase(); t.textContent = String(i.sentiment) + ' (AI estimate)'; li.appendChild(t); }
            ul.appendChild(li);
        });
        body.appendChild(ul);
    } catch { if (mine === token) body.textContent = 'Could not load the headlines. Try again.'; }
}

// ---- Action drawer: check a story as a claim, or draft a response, without leaving the feed ----
export interface DrawerArticle { title: string; url?: string; source?: string; language?: string; sector?: string | null; audience?: string | null; sentiment?: string | null }
export interface DrawerHooks { onOpenClaimCheck?: (claim: string) => void; onOpenComposer?: () => void }
const LANG_NAMES: Record<string, string> = { en: 'English', ms: 'Bahasa Malaysia', zh: 'Chinese', ta: 'Tamil' };
const LANG_PILL: Record<string, string> = { en: 'EN', ms: 'BM', zh: '中文', ta: 'தமிழ்' };

const post = async (url: string, body: unknown) => {
    const res = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error(data.error || 'Something went wrong (HTTP ' + res.status + ').');
    return data;
};
const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

/** Opens the slide-over for one story. The feed behind it keeps its scroll position and its filters. */
export async function openActionDrawer(kind: 'claim' | 'draft', a: DrawerArticle, hooks: DrawerHooks = {}): Promise<void> {
    const p = ensure(); ++token;
    lastFocus = document.activeElement as HTMLElement | null;
    p.replaceChildren(); p.classList.add('evd--narrow');
    const head = mk('header', 'evd__head'); const h = mk('h3', '', kind === 'claim' ? 'Check as claim' : 'Draft response');
    const x = mk('button', 'btn btn-outline', 'Close'); x.type = 'button'; x.addEventListener('click', () => { p.classList.remove('evd--narrow'); closeEvidence(); });
    head.append(h, x);
    const body = mk('div', 'evd__body');
    // the story
    const card = mk('div', 'evd__story');
    const link = mk('a', '', decodeEntities(a.title)); link.href = /^https?:\/\//i.test(a.url || '') ? String(a.url) : '#'; link.target = '_blank'; link.rel = 'noopener noreferrer';
    const meta = mk('div', 'text-secondary'); meta.textContent = [a.source, LANG_PILL[a.language || ''] || '', a.sector, a.audience, a.sentiment].filter(Boolean).join(' · ');
    card.append(mk('strong', '', 'The story'), link, meta); body.appendChild(card);
    const out = mk('div', 'evd__out'); out.setAttribute('aria-live', 'polite');
    const note = (text: string, bad = false) => { out.replaceChildren(mk('p', bad ? 'error-message' : 'text-secondary', text)); };

    if (kind === 'claim') {
        const claim = mk('textarea', 'textarea textarea-bordered w-full'); claim.rows = 3; claim.maxLength = 500; claim.value = decodeEntities(a.title); claim.setAttribute('aria-label', 'The claim to check');
        const go = mk('button', 'btn btn-primary', 'Check this claim'); go.type = 'button';
        body.append(mk('p', 'text-secondary', 'The headline is the claim. Edit it to check something narrower. The check reads stored coverage only.'), claim, go, out);
        go.addEventListener('click', async () => {
            go.disabled = true; note('Checking against stored coverage…');
            try {
                const d = await post('/api/claim', { claim: claim.value });
                out.replaceChildren();
                const v = mk('p'); v.append(mk('strong', '', 'Verdict: '), document.createTextNode(d.verdict || 'No verdict'), document.createTextNode(d.confidence ? ' (confidence ' + d.confidence + ')' : ''));
                out.appendChild(v);
                if (d.reasoning) out.appendChild(mk('p', '', d.reasoning));
                out.appendChild(mk('p', 'text-secondary', 'AI estimate from stored headlines only. “Unverified” means no evidence was found, not that the claim is false.'));
                const group = (title: string, idx: number[]) => { if (!idx || !idx.length) return; out.appendChild(mk('h4', '', title)); const ul = mk('ul', 'dash-list'); for (const i of idx) { const e = (d.evidence || [])[i]; if (!e) continue; const li = mk('li'); const l = mk('a', '', decodeEntities(String(e.title))); l.href = /^https?:\/\//i.test(e.url || '') ? e.url : '#'; l.target = '_blank'; l.rel = 'noopener noreferrer'; li.append(l, mk('div', 'text-secondary', String(e.source || ''))); ul.appendChild(li); } out.appendChild(ul); };
                group('Supporting', d.supporting); group('Contradicting', d.contradicting);
                if (hooks.onOpenClaimCheck) { const full = mk('button', 'btn btn-outline', 'Open the full Claim Check'); full.type = 'button'; full.addEventListener('click', () => { closeEvidence(); hooks.onOpenClaimCheck!(claim.value); }); out.appendChild(full); }
            } catch (e: any) { note(e.message, true); }
            go.disabled = false;
        });
    } else {
        const brief = mk('textarea', 'textarea textarea-bordered w-full'); brief.rows = 5; brief.maxLength = 2000;
        brief.value = 'Write a short response to this coverage: "' + decodeEntities(a.title) + '"' + (a.source ? ' (' + a.source + ')' : '') + '. State our position calmly and factually. Do not add facts that are not in the headline; leave [placeholders] for any figure or quote we must supply.';
        brief.setAttribute('aria-label', 'Brief for the response');
        const lang = mk('select', 'select select-bordered'); for (const [v, l] of Object.entries(LANG_NAMES)) { const o = mk('option', '', l); o.value = v; lang.appendChild(o); } lang.value = LANG_NAMES[a.language || ''] ? String(a.language) : 'en';
        const go = mk('button', 'btn btn-primary', 'Write the drafts'); go.type = 'button';
        const row = mk('div', 'evd__row'); row.append(mk('label', '', 'Language '), lang, go);
        body.append(mk('p', 'text-secondary', 'AI writes two first drafts in your brand voice. Check every fact and figure before you use one.'), brief, row, out);
        go.addEventListener('click', async () => {
            go.disabled = true; note('Writing the drafts…');
            try {
                const d = await post('/api/draft', { brief: brief.value, language: lang.value, format: 'general', variants: 2 });
                out.replaceChildren();
                (d.drafts || []).forEach((dr: any, i: number) => {
                    const c = mk('div', 'evd__draft'); c.appendChild(mk('strong', '', 'Option ' + (i + 1) + (dr.headline ? ': ' + dr.headline : '')));
                    if (dr.body) c.appendChild(mk('p', '', dr.body)); if (dr.cta) c.appendChild(mk('p', 'text-secondary', dr.cta));
                    (dr.warnings || []).forEach((w: string) => c.appendChild(mk('p', 'error-message', w)));
                    const copy = mk('button', 'btn btn-outline', 'Copy'); copy.type = 'button';
                    copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText([dr.headline, dr.body, dr.cta].filter(Boolean).join('\n\n')); copy.textContent = 'Copied'; } catch { copy.textContent = 'Select and copy it'; } });
                    c.appendChild(copy); out.appendChild(c);
                });
                if (!(d.drafts || []).length) note('No drafts came back. Try again.', true);
                if (hooks.onOpenComposer) { const full = mk('button', 'btn btn-outline', 'Open Composer'); full.type = 'button'; full.addEventListener('click', () => { closeEvidence(); hooks.onOpenComposer!(); }); out.appendChild(full); }
            } catch (e: any) { note(e.message, true); }
            go.disabled = false;
        });
    }
    p.append(head, body);
    p.hidden = false; backdrop!.hidden = false; document.body.classList.add('evd-open'); x.focus();
}
