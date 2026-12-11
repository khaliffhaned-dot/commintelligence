// Modules: related screens shown as one menu entry with tabs, so the side menu is shorter and a task that spans two screens stays together.
// The screens themselves are unchanged: each still draws itself into its own container. A module only (1) shows its first screen in the menu
// under the module's name, hides the other screens' menu rows, and (2) the tab bar above the open screen is the React component
// src/ui/ModuleTabs.tsx, which listens for the same "prvail:view" event.

export type ModuleTab = { view: string; label: string };
export type Module = { name: string; tabs: ModuleTab[] };

export const MODULES: Module[] = [
    // Today: what needs doing now, and the week in numbers with the Weekly report.
    { name: 'Today', tabs: [{ view: 'attention-view', label: 'What needs attention' }, { view: 'dashboard-overview-view', label: 'This week' }] },
    // Coverage: everything said about a client in one place. Clippings fill themselves from the stories that name the client; All news is the wider feed.
    { name: 'Coverage', tabs: [{ view: 'client-coverage-view', label: 'This client' }, { view: 'signal-clippings-view', label: 'Clippings' }, { view: 'signal-feed-view', label: 'All news' }, { view: 'client-portfolio-view', label: 'All clients' }] },
    { name: 'Audio & Images', tabs: [{ view: 'signal-audio-view', label: 'Audio and video' }, { view: 'signal-image-analysis-view', label: 'Images' }] },
    { name: 'Map & Sectors', tabs: [{ view: 'nusapulse-map-view', label: 'Regional map' }, { view: 'nusapulse-insights-view', label: 'Sector analysis' }] },
    { name: 'Verify', tabs: [{ view: 'veritas-claim-view', label: 'Claim check' }, { view: 'veritas-cases-view', label: 'Case files' }, { view: 'veritas-integrity-view', label: 'Risk summary' }] },
    { name: 'Reputation', tabs: [{ view: 'aegis-3r-view', label: '3R watch' }, { view: 'aegis-reputation-view', label: 'Reputation monitor' }, { view: 'aegis-scenario-view', label: 'Scenario planner' }] },
    { name: 'Create', tabs: [{ view: 'amplify-campaign-view', label: 'Campaign builder' }, { view: 'amplify-composer-view', label: 'Composer' }] },
    { name: 'Pitches & Media', tabs: [{ view: 'outreach-pitches-view', label: 'Pitch board' }, { view: 'outreach-contacts-view', label: 'Media list' }] },
    { name: 'Objectives & Impact', tabs: [{ view: 'measure-objectives-view', label: 'Objectives and report' }, { view: 'measure-indicators-view', label: 'Outcomes and impact' }] },
    { name: 'Team & Tasks', tabs: [{ view: 'workspace-workflow-view', label: 'Campaigns and tasks' }, { view: 'team-members-view', label: 'Members and invites' }] },
];

/** The module a screen belongs to, or undefined when it stands alone. */
export function moduleOf(view: string): Module | undefined {
    return MODULES.find((m) => m.tabs.some((t) => t.view === view));
}

/** Menu rows: the first screen of each module stays (renamed), the others go. */
export function mergeMenu(doc: Document): void {
    for (const m of MODULES) {
        m.tabs.forEach((t, i) => {
            const link = doc.querySelector<HTMLElement>(`.sub-nav-item[data-view="${t.view}"]`);
            if (!link || link.dataset.module) return;
            link.dataset.module = m.name;
            if (i === 0) { link.dataset.title = (link.textContent || '').trim(); link.textContent = m.name; }
            else (link.closest('li') as HTMLElement | null)?.classList.add('module-hidden');
        });
    }
}

/** Marks the visible row of the module that holds the open screen, so the menu shows where you are. */
export function markModule(doc: Document, view: string): void {
    doc.querySelectorAll('.sub-nav-item.module-active').forEach((el) => el.classList.remove('module-active'));
    const m = moduleOf(view);
    if (!m) return;
    const first = doc.querySelector<HTMLElement>(`.sub-nav-item[data-view="${m.tabs[0].view}"]`);
    if (first && !first.classList.contains('active')) first.classList.add('module-active');
}

export function initModules(doc: Document): void {
    mergeMenu(doc);
    doc.addEventListener('prvail:view', (e) => {
        const view = (e as CustomEvent).detail && (e as CustomEvent).detail.view;
        if (typeof view !== 'string') return;
        markModule(doc, view);
    });
}
