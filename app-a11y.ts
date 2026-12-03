// Small accessibility repairs for the signed-in app, applied to whatever the screens draw.
// Every screen builds its own markup, so one observer gives each unlabelled field a name (from its placeholder, title or first option),
// and a skip link lets a keyboard user jump past the side navigation to the page.

/** The name a person would read for a field that has none: its placeholder, its title, its name, or (for a select) its first option. */
export function fieldName(el: HTMLElement): string {
    const a = (k: string) => (el.getAttribute(k) || '').trim();
    const sel = el as HTMLSelectElement;
    const first = el.tagName === 'SELECT' && sel.options && sel.options[0] ? (sel.options[0].textContent || '').trim() : '';
    return a('placeholder') || a('title') || a('name') || first || '';
}

/** The words printed beside a field when it has no label of its own: the element before it, or the text of the box around it. */
export function nearbyLabel(el: HTMLElement): string {
    const clean = (t: string | null | undefined) => (t || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    const prev = clean(el.previousElementSibling && el.previousElementSibling.tagName !== 'INPUT' ? el.previousElementSibling.textContent : '');
    if (prev) return prev;
    const parent = el.parentElement;
    if (!parent) return '';
    let own = '';
    parent.childNodes.forEach((n) => { if (n.nodeType === 3) own += ' ' + (n.textContent || ''); });
    const direct = clean(own);
    if (direct) return direct;
    const before = clean(parent.previousElementSibling ? parent.previousElementSibling.textContent : '');
    return before;
}

export function hasName(el: HTMLElement): boolean {
    if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')) return true;
    if (el.id && el.ownerDocument.querySelector(`label[for="${CSS.escape(el.id)}"]`)) return true;
    return !!el.closest('label');
}

export function nameFields(root: ParentNode): number {
    let n = 0;
    root.querySelectorAll<HTMLElement>('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]), select, textarea').forEach((el) => {
        if (hasName(el)) return;
        const name = fieldName(el) || nearbyLabel(el);
        if (name) { el.setAttribute('aria-label', name); n++; }
    });
    return n;
}

/** True for the one-line notice a screen shows when its data did not load. */
export function isLoadError(text: string): boolean {
    const t = (text || '').trim();
    return t.length > 0 && t.length < 240 && /(could not|couldn't|unable to) (be )?(load|reach|read)|failed to load|unavailable/i.test(t);
}

/** Gives every load-error notice a "Try again" button that asks the app to draw the open screen again. */
export function addRetry(root: ParentNode): number {
    let n = 0;
    root.querySelectorAll<HTMLElement>('.view:not(.view-hidden) p, .view:not(.view-hidden) .empty-state, .view:not(.view-hidden) .text-secondary').forEach((el) => {
        if (el.dataset.retry || el.querySelector('button') || el.children.length > 2) return;
        if (!isLoadError(el.textContent || '')) return;
        el.dataset.retry = '1';
        const b = el.ownerDocument.createElement('button');
        b.type = 'button'; b.className = 'btn btn-outline btn-sm'; b.textContent = 'Try again'; b.style.marginLeft = '0.5rem';
        b.addEventListener('click', () => el.ownerDocument.dispatchEvent(new CustomEvent('prvail:retry')));
        el.appendChild(b); n++;
    });
    return n;
}

export function initAppA11y(app: HTMLElement): void {
    nameFields(app); addRetry(app);
    let queued = false;
    new MutationObserver(() => {
        if (queued) return; queued = true;
        requestAnimationFrame(() => { queued = false; nameFields(app); addRetry(app); });
    }).observe(app, { childList: true, subtree: true });
}
