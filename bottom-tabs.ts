// The phone's way around: a bar of four daily destinations at the bottom of the screen and a More button that opens the full menu (the same
// drawer the header button opens). The first tab reads Today because that is the screen it opens.
// Under the header, on the dashboard only, a strip of pills runs the dashboard's own actions. Everything here
// only forwards to what already exists, so there is one place that knows what each screen is.

export const TABS: { view: string; label: string; icon: string }[] = [
    { view: 'dashboard-overview-view', label: 'Today', icon: 'M3 12l9-8 9 8M5 10v10h5v-6h4v6h5V10' },
    { view: 'signal-feed-view', label: 'Monitor', icon: 'M4 6h16M4 12h16M4 18h10' },
    { view: 'veritas-claim-view', label: 'Verify', icon: 'M9 12l2 2 4-4M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z' },
    { view: 'dashboard-assistant-view', label: 'V.Ai', icon: 'M21 12a8 8 0 01-11.5 7.2L4 20l1-4.5A8 8 0 1121 12z' },
];

/**
 * Screens kept for the desktop. The phone is for checking and reacting: the briefing, coverage, the feed, claim checks, 3R and reputation alerts and
 * V.Ai. Building (campaigns, composer, pitches, newsroom), analysis that needs room (map, sectors, images, audio, clippings), planning and team admin
 * are left out of the phone's menu. They still open from a link or Search, so nothing breaks; they are just not offered.
 */
export const DESKTOP_ONLY = [
    'client-portfolio-view', 'nusapulse-map-view', 'nusapulse-insights-view',
    'veritas-cases-view', 'aegis-scenario-view', 'amplify-campaign-view', 'amplify-composer-view', 'engage-newsroom-view', 'outreach-pitches-view',
    'outreach-contacts-view', 'measure-objectives-view', 'measure-indicators-view', 'workspace-workflow-view', 'marketing-view', 'team-members-view', 'workspace-feeds-view',
];

/** Tags the menu entries for those screens; the stylesheet hides them on a phone. */
export function markDesktopOnly(root: Document = document): number {
    let n = 0;
    root.querySelectorAll<HTMLElement>('.sub-nav-item[data-view]').forEach((a) => { if (DESKTOP_ONLY.includes(a.dataset.view || '')) { a.setAttribute('data-desk', ''); n++; } });
    return n;
}

/** Which tab, if any, a visible view belongs to. */
export function tabFor(viewId: string | null): string | null {
    return TABS.some((t) => t.view === viewId) ? viewId : null;
}

const svg = (d: string) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

export function initBottomTabs(go: (view: string) => void, root: Document = document): boolean {
    const main = root.getElementById('main-content');
    const header = root.querySelector('.main-wrapper > .header');
    if (!main || !header || root.getElementById('bottom-tabs')) return false;

    markDesktopOnly(root);
    const navEl = root.querySelector('.sidebar__nav');
    if (navEl && !root.getElementById('desk-note')) { const p = root.createElement('p'); p.id = 'desk-note'; p.className = 'desk-note'; p.textContent = 'Full features are on the desktop: campaigns, composer, newsroom, pitches, the map, sector analysis, reports and team settings.'; navEl.appendChild(p); }
    const nav = root.createElement('nav');
    nav.id = 'bottom-tabs'; nav.className = 'bottom-tabs'; nav.setAttribute('aria-label', 'Main');
    const buttons = TABS.map((t) => {
        const b = root.createElement('button');
        b.type = 'button'; b.dataset.tabView = t.view; b.className = 'bottom-tabs__tab';
        b.innerHTML = svg(t.icon) + `<span>${t.label}</span>`;
        b.addEventListener('click', () => go(t.view));
        nav.appendChild(b);
        return b;
    });
    const more = root.createElement('button');
    more.type = 'button'; more.className = 'bottom-tabs__tab'; more.setAttribute('aria-haspopup', 'dialog');
    more.innerHTML = svg('M5 12h.01M12 12h.01M19 12h.01') + '<span>More</span>';
    more.addEventListener('click', () => root.getElementById('nav-toggle')?.click());
    nav.appendChild(more);
    root.getElementById('app-container')?.appendChild(nav);

    const strip = root.createElement('div');
    strip.id = 'mobile-strip'; strip.className = 'mobile-strip'; strip.hidden = true;
    strip.setAttribute('role', 'toolbar'); strip.setAttribute('aria-label', 'Dashboard actions');
    const pill = (label: string, target: string | null) => {
        const el = root.createElement(target ? 'button' : 'span');
        el.className = 'mobile-strip__pill'; el.textContent = label;
        if (target) { (el as HTMLButtonElement).type = 'button'; el.addEventListener('click', () => (root.getElementById(target) as HTMLElement | null)?.click()); }
        return el;
    };
    strip.append(pill('Last 7d', null), pill('Social buzz', 'dash-social-go'), pill('Export', 'dash-export-pdf'));
    header.after(strip);

    // A laptop-first screen still opens on a phone from a link or Search. Say why it feels cramped, at the top of that screen only.
    const banner = root.createElement('p');
    banner.id = 'desk-banner'; banner.className = 'desk-banner'; banner.hidden = true;
    banner.textContent = 'This screen is built for a laptop. It works here, but is easier on a bigger screen.';
    main.prepend(banner);

    const sync = () => {
        const visible = [...main.querySelectorAll<HTMLElement>('.view')].find((v) => !v.classList.contains('view-hidden'));
        const current = tabFor(visible?.id || null);
        buttons.forEach((b) => { const on = b.dataset.tabView === current; b.classList.toggle('is-current', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
        more.classList.toggle('is-current', !current);
        strip.hidden = visible?.id !== 'dashboard-overview-view';
        banner.hidden = !DESKTOP_ONLY.includes(visible?.id || '');
    };
    new MutationObserver(sync).observe(main, { subtree: true, attributes: true, attributeFilter: ['class'] });
    sync();
    return true;
}
