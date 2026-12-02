// The landing page's modules, as a selector on a wide screen: the stages down the left, the chosen module's full card on the right.
// It is built from the cards already in the page, so the words are never repeated or edited here, and with no script (or on a phone) the
// cards simply stay as the grid they are. Arrow keys move between the stages; the chosen stage is announced as selected.

export function initModulesSelector(root: ParentNode = document): boolean {
    const section = root.querySelector<HTMLElement>('#modules');
    const grid = section?.querySelector<HTMLElement>('.features-grid');
    if (!section || !grid || section.querySelector('.msel')) return false;
    const cards = [...grid.querySelectorAll<HTMLElement>(':scope > .feature-card')];
    if (cards.length < 2) return false;

    const wrap = document.createElement('div');
    wrap.className = 'msel';
    const list = document.createElement('div');
    list.className = 'msel__list';
    list.setAttribute('role', 'tablist');
    list.setAttribute('aria-orientation', 'vertical');
    list.setAttribute('aria-label', 'Modules');
    const panel = document.createElement('div');
    panel.className = 'msel__panel';
    panel.setAttribute('role', 'tabpanel');
    panel.tabIndex = 0;

    const tabs = cards.map((card, i) => {
        const title = card.querySelector('.feature-card__title')?.textContent?.trim() || `Module ${i + 1}`;
        const tag = card.querySelector('.feature-card__tag')?.textContent?.trim() || '';
        const b = document.createElement('button');
        b.type = 'button'; b.id = `msel-tab-${i}`; b.className = 'msel__tab'; b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', 'msel-panel');
        const name = document.createElement('strong'); name.textContent = title;
        const sub = document.createElement('span'); sub.textContent = tag;
        b.append(name, sub);
        list.appendChild(b);
        return b;
    });
    panel.id = 'msel-panel';

    const show = (i: number, focus = false) => {
        tabs.forEach((t, j) => { t.setAttribute('aria-selected', String(j === i)); t.tabIndex = j === i ? 0 : -1; });
        panel.setAttribute('aria-labelledby', `msel-tab-${i}`);
        panel.replaceChildren(cards[i].cloneNode(true));
        if (focus) tabs[i].focus();
    };
    list.addEventListener('click', (e) => { const i = tabs.indexOf((e.target as HTMLElement).closest('button') as HTMLButtonElement); if (i >= 0) show(i); });
    list.addEventListener('keydown', (e) => {
        const cur = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
        const next = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? (cur + 1) % tabs.length : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? (cur - 1 + tabs.length) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
        if (next < 0) return;
        e.preventDefault(); show(next, true);
    });

    wrap.append(list, panel);
    grid.before(wrap);
    section.classList.add('modules--selector');
    show(0);
    return true;
}
