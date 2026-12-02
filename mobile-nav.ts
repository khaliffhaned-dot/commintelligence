// The menu on a phone. Below 769px wide the sidebar is a drawer: closed by default, opened with the menu button in the header, closed again by
// choosing a screen, tapping outside it, or pressing Escape. While it is closed it is `inert`, so keyboard and screen-reader users never land
// on links they cannot see. On a wider screen none of this applies and the sidebar stays where it always was.

export const MOBILE_QUERY = '(max-width: 768px)';

/** What the drawer and its button should look like for a screen size and an open/closed state. A wide screen is never "open" or "inert". */
export function navState(isMobile: boolean, open: boolean) {
    const shown = isMobile && open;
    return { open: shown, inert: isMobile && !open, expanded: shown, label: shown ? 'Close menu' : 'Open menu' };
}

export function initMobileNav(root: Document = document): void {
    const sidebar = root.getElementById('sidebar');
    const toggle = root.getElementById('nav-toggle');
    const backdrop = root.getElementById('nav-backdrop');
    if (!sidebar || !toggle || sidebar.dataset.navWired === '1') return; // the shell can be set up more than once: wire it once
    sidebar.dataset.navWired = '1';
    const mq = typeof matchMedia === 'function' ? matchMedia(MOBILE_QUERY) : null;
    let open = false;

    const apply = (focusToggle = false) => {
        const s = navState(!!mq && mq.matches, open);
        root.body.classList.toggle('nav-open', s.open);
        toggle.setAttribute('aria-expanded', String(s.expanded));
        toggle.setAttribute('aria-label', s.label);
        (sidebar as HTMLElement & { inert: boolean }).inert = s.inert;
        if (focusToggle) toggle.focus();
    };
    const setOpen = (v: boolean, focusToggle = false) => { open = v; apply(focusToggle); };

    // On a wide screen the same button collapses the sidebar to an icon rail and back; the choice is remembered.
    const store = (v?: string) => { try { if (v === undefined) return localStorage.getItem('sidebar'); localStorage.setItem('sidebar', v); } catch { /* storage can be unavailable */ } return null; };
    const chevron = root.getElementById('sidebar-collapse');
    const paintRail = () => {
        const collapsed = root.body.classList.contains('sidebar-collapsed');
        if (mq && mq.matches) return;
        const label = collapsed ? 'Expand side navigation' : 'Collapse side navigation';
        for (const b of [toggle, chevron]) { if (!b) continue; b.setAttribute('aria-expanded', String(!collapsed)); b.setAttribute('aria-label', label); }
    };
    /** Collapses the sidebar to the icon rail, or expands it again; remembered for next time. */
    const toggleRail = () => { const c = root.body.classList.toggle('sidebar-collapsed'); store(c ? 'collapsed' : 'expanded'); paintRail(); };
    chevron?.addEventListener('click', toggleRail);
    if (store() === 'collapsed') root.body.classList.add('sidebar-collapsed');
    toggle.addEventListener('click', () => {
        if (mq && !mq.matches) { toggleRail(); return; }
        setOpen(!open);
        if (open) (sidebar.querySelector<HTMLElement>('.sub-nav-item.active, .nav-item') || sidebar).focus();
    });
    backdrop?.addEventListener('click', () => setOpen(false));
    sidebar.addEventListener('click', (e) => {
        if (mq && !mq.matches && root.body.classList.contains('sidebar-collapsed') && (e.target as HTMLElement).closest('.nav-item')) { root.body.classList.remove('sidebar-collapsed'); store('expanded'); paintRail(); }
    });
    root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) setOpen(false, true); });
    sidebar.addEventListener('click', (e) => { if (open && (e.target as HTMLElement).closest('.sub-nav-item')) setOpen(false); }); // chose a screen
    if (mq) {
        const onChange = () => { if (!mq.matches) open = false; apply(); };
        if (mq.addEventListener) mq.addEventListener('change', onChange); else mq.addListener(onChange);
    }
    apply();
    paintRail();
}
