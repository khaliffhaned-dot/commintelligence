// Morning Attention: what needs a person today, ranked.
// Built with DOM calls. Each item offers a primary action that the rest of the app can listen for.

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

export async function renderAttentionView(container: HTMLElement): Promise<void> {
    container.replaceChildren();
    const head = el('div', 'view-header');
    const hd = el('div');
    hd.append(
        el('h2', '', 'Today'),
        el('p', 'text-secondary', 'What needs attention. 3R issues that name a client, overdue pitch follow-ups, approvals waiting on you, and high-confidence risk flags. Advisory only — read the original before acting.'),
    );
    head.appendChild(hd);

    const list = el('ul', 'dash-list');
    container.append(head, list);

    list.replaceChildren(el('li', 'text-secondary', 'Loading…'));
    try {
        const d = await api('/api/attention');
        list.replaceChildren();
        if (!d.items || !d.items.length) {
            list.appendChild(el('li', 'text-secondary', 'Nothing urgent right now. Coverage, pitches and approvals are quiet.'));
            return;
        }
        for (const it of d.items) {
            const li = el('li', 'dash-headline');
            const title = el('strong', '', it.title);
            const detail = el('div', 'text-secondary', it.detail || '');
            const actions = el('div', 'att-actions');
            if (it.url) {
                const a = el('a', 'btn btn-outline btn-sm', 'Open');
                a.href = it.url;
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                actions.appendChild(a);
            }
            if (it.action) {
                const btn = el('button', 'btn btn-primary btn-sm', it.action);
                btn.type = 'button';
                btn.addEventListener('click', () => {
                    // Let other parts of the app (composer, cases, pitches) listen and open the right screen.
                    document.dispatchEvent(new CustomEvent('prvail:attention-action', {
                        detail: { hint: it.actionHint, meta: it.meta, title: it.title },
                    }));
                });
                actions.appendChild(btn);
            }
            li.append(title, detail, actions);
            list.appendChild(li);
        }
        const note = el('li', 'text-secondary', d.note || '');
        list.appendChild(note);
    } catch (e: any) {
        list.replaceChildren(el('li', 'error-message', e.message));
    }
}
