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
    const p = ensure(); const mine = ++token;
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
