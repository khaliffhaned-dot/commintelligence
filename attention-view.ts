// Today: the morning screen. A greeting, three summary cards (articles, sentiment, risk flags),
// the latest headlines, the items that need a person, and quick actions.
// Action buttons store context and open the matching screen via attention-bridge.

import { goFromAttention } from './attention-bridge';
import { isNonEnglish, translateHeadline } from './ai-actions';
import { RISK_TOOLTIP, riskFlagText } from './risk-badge';
import { previewImage } from './media-preview';

const api = async (url: string) => {
    const res = await fetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' } });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { window.dispatchEvent(new CustomEvent('prvail-auth-required')); throw new Error('Your session has ended. Please sign in again.'); }
    if (!res.ok) throw new Error(data.error || 'Something went wrong (HTTP ' + res.status + ').');
    return data;
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
};

const KIND: Record<string, { label: string; tone: string }> = {
    r3: { label: '3R', tone: 'danger' },
    pitch: { label: 'Pitch', tone: 'warning' },
    approval: { label: 'Approval', tone: 'info' },
    risk: { label: 'Risk', tone: 'danger' },
};

const open = (view: string) => {
    const link = document.querySelector<HTMLElement>(`.sub-nav-item[data-view="${view}"]`);
    if (link) link.click();
};

const greeting = () => {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};

const ago = (ts: number) => {
    const m = Math.max(1, Math.round((Date.now() / 1000 - ts) / 60));
    return m < 60 ? m + ' min ago' : m < 2880 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago';
};

const link = (text: string, view: string) => {
    const b = el('button', 'today-link', text + ' →');
    b.type = 'button';
    b.addEventListener('click', () => open(view));
    return b;
};

const card = (title: string) => {
    const c = el('section', 'today-card');
    c.appendChild(el('h3', 'today-card__title', title));
    return c;
};

const NS = 'http://www.w3.org/2000/svg';

function sentimentRing(pos: number, neu: number, neg: number): SVGElement {
    const total = pos + neu + neg || 1;
    const R = 40, C = 2 * Math.PI * R;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('class', 'today-ring');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `${Math.round((pos / total) * 100)}% positive, ${Math.round((neu / total) * 100)}% neutral, ${Math.round((neg / total) * 100)}% negative`);
    let offset = 0;
    for (const [n, cls] of [[pos, 'pos'], [neu, 'neu'], [neg, 'neg']] as [number, string][]) {
        const len = (n / total) * C;
        const c = document.createElementNS(NS, 'circle');
        c.setAttribute('cx', '50'); c.setAttribute('cy', '50'); c.setAttribute('r', String(R));
        c.setAttribute('fill', 'none'); c.setAttribute('stroke-width', '12');
        c.setAttribute('class', 'today-ring__' + cls);
        c.setAttribute('stroke-dasharray', `${len} ${C - len}`);
        c.setAttribute('stroke-dashoffset', String(-offset));
        c.setAttribute('transform', 'rotate(-90 50 50)');
        svg.appendChild(c);
        offset += len;
    }
    return svg;
}

function sparkline(values: number[]): SVGElement {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 30');
    svg.setAttribute('class', 'today-spark');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const max = Math.max(1, ...values);
    const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - (v / max) * 26}`);
    const p = document.createElementNS(NS, 'polyline');
    p.setAttribute('points', pts.join(' '));
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke-width', '2');
    p.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.appendChild(p);
    return svg;
}

const legendRow = (cls: string, label: string, value: string) => {
    const r = el('li', 'today-legend__row');
    r.append(el('span', 'today-dot today-dot--' + cls), el('span', 'today-legend__label', label), el('span', 'today-legend__value', value));
    return r;
};

export async function renderAttentionView(container: HTMLElement): Promise<void> {
    container.replaceChildren();

    const head = el('div', 'today-head');
    const hl = el('h2', '', greeting());
    head.append(hl, el('p', 'text-secondary', "Here's what is happening with your coverage. Advisory only: read the original before acting."));
    const grid = el('div', 'today-grid');
    const rest = el('div', 'today-rest');
    container.append(head, grid, rest);
    rest.appendChild(el('p', 'text-secondary', 'Loading…'));

    const [me, ov, att] = await Promise.all([
        api('/api/auth/me').catch(() => null),
        api('/api/overview').catch(() => null),
        api('/api/attention').catch((e: Error) => ({ error: e.message })),
    ]);
    rest.replaceChildren();
    const first = me && me.user && typeof me.user.name === 'string' ? me.user.name.trim().split(/\s+/)[0] : '';
    if (first) hl.textContent = `${greeting()}, ${first}`;

    const items: any[] = att && Array.isArray(att.items) ? att.items : [];

    if (ov) {
        // 1. Articles in the last 24 hours
        const c1 = card('Articles, last 24 hours');
        const n = ov.articles24h || 0, prev = ov.articlesPrev24h || 0;
        c1.appendChild(el('p', 'today-big', String(n)));
        const delta = prev > 0 ? Math.round(((n - prev) / prev) * 100) : null;
        c1.appendChild(el('p', 'text-secondary today-delta', delta === null ? 'No earlier day to compare with yet.' : `${delta >= 0 ? '↑' : '↓'} ${Math.abs(delta)}% vs the day before`));
        const days: number[] = (ov.trend || []).map((d: any) => d.n || 0);
        if (days.length > 1) c1.appendChild(sparkline(days));
        c1.appendChild(link('View all news', 'signal-feed-view'));
        grid.appendChild(c1);

        // 2. Sentiment, last 7 days
        const mix = ov.sentimentMix || {};
        const pos = mix.Positive || 0, neu = mix.Neutral || 0, neg = mix.Negative || 0;
        const tot = pos + neu + neg;
        const c2 = card('Sentiment, last 7 days');
        if (tot) {
            const wrap = el('div', 'today-ringwrap');
            wrap.appendChild(sentimentRing(pos, neu, neg));
            const mid = el('div', 'today-ringwrap__mid');
            mid.append(el('strong', '', Math.round((pos / tot) * 100) + '%'), el('span', 'text-secondary', 'Positive'));
            wrap.appendChild(mid);
            c2.appendChild(wrap);
            const ul = el('ul', 'today-legend');
            ul.append(
                legendRow('pos', 'Positive', Math.round((pos / tot) * 100) + '%'),
                legendRow('neu', 'Neutral', Math.round((neu / tot) * 100) + '%'),
                legendRow('neg', 'Negative', Math.round((neg / tot) * 100) + '%'),
            );
            c2.appendChild(ul);
            c2.appendChild(el('p', 'text-secondary today-note', `${tot} tagged articles. Tags are an AI estimate.`));
        } else {
            c2.appendChild(el('p', 'text-secondary', 'No tagged articles in the last 7 days yet.'));
        }
        c2.appendChild(link('See coverage', 'client-coverage-view'));
        grid.appendChild(c2);
    }

    // 3. Risk flags, counted from the attention list (items a person should look at)
    const nRisk = items.filter((i) => i.kind === 'risk').length;
    const nR3 = items.filter((i) => i.kind === 'r3').length;
    // The title says what the count covers, so it cannot be confused with the wider Risk summary screen.
    const c3 = card('Risk flags and 3R, last 24 hours');
    c3.appendChild(el('p', 'today-big' + (nRisk + nR3 ? ' today-big--danger' : ''), String(nRisk + nR3)));
    const ul3 = el('ul', 'today-legend');
    ul3.append(legendRow('neg', 'Risk flags on news', String(nRisk)), legendRow('neu', '3R (race, religion, royalty) issues naming a client', String(nR3)));
    c3.append(ul3, link('See all risk flags', 'veritas-integrity-view'), link('Open 3R watch', 'aegis-3r-view'));
    grid.appendChild(c3);

    // AI briefing: a short written read of the last 24 hours with one suggested next step. Loaded after the screen, so a slow model never holds it up.
    const brief = card('AI briefing');
    brief.appendChild(el('p', 'text-secondary', 'Writing the briefing…'));
    rest.appendChild(brief);
    api('/api/ai-summary' + ((window as any).__prvailClientId ? '?clientId=' + encodeURIComponent((window as any).__prvailClientId) : '')).then((s: any) => {
        brief.replaceChildren(el('h3', 'today-card__title', 'AI briefing'));
        brief.appendChild(el('p', '', s.summary));
        if (s.action) brief.appendChild(el('p', 'today-note', 'Suggested next step: ' + s.action));
        brief.appendChild(el('p', 'text-secondary today-note', 'AI estimate from the last 24 hours of headlines. Read the originals before acting.'));
    }).catch((e: Error) => { brief.replaceChildren(el('h3', 'today-card__title', 'AI briefing'), el('p', 'text-secondary', 'The briefing is not available right now. ' + e.message)); });

    // Latest headlines
    if (ov && Array.isArray(ov.latest) && ov.latest.length) {
        const sec = card('Latest headlines');
        const list = el('ul', 'today-list');
        for (const it of ov.latest.slice(0, 5)) {
            const li = el('li', 'today-row');
            const a = el('a', 'today-row__title', it.title);
            a.href = it.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
            if (it.imageUrl) { const th = previewImage(it.imageUrl, '', String(it.source || '')); th.className = 'today-row__thumb media-fallback-img'; th.width = 64; th.height = 48; th.referrerPolicy = 'no-referrer'; li.appendChild(th); }
            li.append(a, el('span', 'text-secondary today-row__meta', [it.source, it.publishedAt ? ago(it.publishedAt) : ''].filter(Boolean).join(' · ')));
            if (isNonEnglish(String(it.title))) {
                const tr = el('button', 'link-button', 'Translate'); tr.type = 'button';
                tr.addEventListener('click', () => { void translateHeadline(tr, li.lastElementChild as HTMLElement, String(it.title)); });
                li.appendChild(tr);
            }
            if (it.sentiment) li.appendChild(el('span', 'att-badge att-badge--' + (it.sentiment === 'Negative' ? 'danger' : it.sentiment === 'Positive' ? 'info' : 'neutral'), it.sentiment));
            list.appendChild(li);
        }
        sec.append(list, link('View all news', 'signal-feed-view'));
        rest.appendChild(sec);
    }

    // What needs attention
    const need = card('What needs attention');
    if (att && att.error) {
        need.appendChild(el('p', 'error-message', att.error));
    } else if (!items.length) {
        need.append(el('p', '', 'Nothing urgent'), el('p', 'text-secondary', 'Coverage, pitches and approvals are quiet right now.'));
    } else {
        const list = el('div', 'att-list');
        for (const it of items) {
            const c = el('div', 'att-card card');
            const body = el('div', 'att-card__body');
            const meta = el('div', 'att-card__meta');
            const k = KIND[it.kind] || { label: it.kind || 'Item', tone: 'neutral' };
            // A risk flag wears the same amber badge as the feed and the Risk summary, with the advisory words on screen.
            if (it.kind === 'risk' && it.meta && it.meta.risk) {
                const flag = el('span', 'badge badge-warning', '⚑ ' + riskFlagText(it.meta.risk, it.meta.riskConf));
                flag.title = RISK_TOOLTIP;
                meta.appendChild(flag);
            } else meta.appendChild(el('span', 'att-badge att-badge--' + k.tone, k.label));
            if (it.detail) meta.appendChild(el('span', 'text-secondary att-card__detail', it.detail));
            body.append(meta, el('h3', 'att-card__title', it.title));
            const actions = el('div', 'att-card__actions');
            if (it.url) {
                const a = el('a', 'btn btn-outline btn-sm', 'Open');
                a.href = it.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
                actions.appendChild(a);
            }
            if (it.action && it.actionHint) {
                const btn = el('button', 'btn btn-primary btn-sm', it.action);
                btn.type = 'button';
                btn.addEventListener('click', () => goFromAttention(it.actionHint, it.meta, it.title));
                actions.appendChild(btn);
            }
            if (actions.childNodes.length) body.appendChild(actions);
            c.appendChild(body);
            list.appendChild(c);
        }
        need.appendChild(list);
        if (att.note) need.appendChild(el('p', 'text-secondary att-note', att.note));
    }
    rest.appendChild(need);

    // Quick actions
    const qa = card('Quick actions');
    const row = el('div', 'today-actions');
    // Each label names the screen it opens. "This week's briefing" is the weekly dashboard, not the PDF.
    for (const [label, view] of [["This week's briefing", 'dashboard-overview-view'], ['Draft a statement', 'amplify-composer-view'], ['Check a claim', 'veritas-claim-view'], ['All clients', 'client-portfolio-view']] as [string, string][]) {
        const b = el('button', 'btn btn-outline btn-sm', label);
        b.type = 'button';
        b.addEventListener('click', () => open(view));
        row.appendChild(b);
    }
    qa.appendChild(row);
    rest.appendChild(qa);
}
