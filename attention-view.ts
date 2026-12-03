// Morning Attention: ranked cards of what needs a person today.
// Action buttons store context and open the matching screen via attention-bridge.

import { goFromAttention } from './attention-bridge';

const api = async (url: string) => {
    const res = await fetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' } });
    const data = await res.json().catch(() => ({}));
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

export async function renderAttentionView(container: HTMLElement): Promise<void> {
    container.replaceChildren();

    const head = el('div', 'view-header');
    const hd = el('div');
    hd.append(
        el('h2', '', 'Today'),
        el('p', 'text-secondary', 'What needs attention. Advisory only — read the original before acting.'),
    );
    head.appendChild(hd);

    const list = el('div', 'att-list');
    container.append(head, list);

    list.appendChild(el('p', 'text-secondary', 'Loading…'));
    try {
        const d = await api('/api/attention');
        list.replaceChildren();
        if (!d.items || !d.items.length) {
            const empty = el('div', 'att-empty card');
            const body = el('div', 'card-body');
            body.append(
                el('h3', '', 'Nothing urgent'),
                el('p', 'text-secondary', 'Coverage, pitches and approvals are quiet right now.'),
            );
            empty.appendChild(body);
            list.appendChild(empty);
            return;
        }

        for (const it of d.items) {
            const card = el('div', 'att-card card');
            const body = el('div', 'att-card__body');

            const meta = el('div', 'att-card__meta');
            const k = KIND[it.kind] || { label: it.kind || 'Item', tone: 'neutral' };
            const badge = el('span', 'att-badge att-badge--' + k.tone, k.label);
            meta.appendChild(badge);
            if (it.detail) meta.appendChild(el('span', 'text-secondary att-card__detail', it.detail));

            const title = el('h3', 'att-card__title', it.title);
            body.append(meta, title);

            const actions = el('div', 'att-card__actions');
            if (it.url) {
                const a = el('a', 'btn btn-outline btn-sm', 'Open');
                a.href = it.url;
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                actions.appendChild(a);
            }
            if (it.action && it.actionHint) {
                const btn = el('button', 'btn btn-primary btn-sm', it.action);
                btn.type = 'button';
                btn.addEventListener('click', () => goFromAttention(it.actionHint, it.meta, it.title));
                actions.appendChild(btn);
            }
            if (actions.childNodes.length) body.appendChild(actions);

            card.appendChild(body);
            list.appendChild(card);
        }

        if (d.note) {
            const note = el('p', 'text-secondary att-note', d.note);
            list.appendChild(note);
        }
    } catch (e: any) {
        list.replaceChildren(el('p', 'error-message', e.message));
    }
}
