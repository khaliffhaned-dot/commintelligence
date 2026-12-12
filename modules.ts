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
    // A tab label is the screen's own name, the same words as its heading and its menu row. The module name is the group above them.
    { name: 'Coverage', tabs: [{ view: 'client-coverage-view', label: 'Client Coverage' }, { view: 'signal-clippings-view', label: 'Clippings' }, { view: 'signal-feed-view', label: 'Real-Time Feed' }, { view: 'client-portfolio-view', label: 'All Clients' }] },
    // Video Analysis leads: uploading a video finds mentions in the sound and in six still frames. Audio Coverage and Image Analysis stay one tab away.
    { name: 'Video Analysis', tabs: [{ view: 'signal-video-view', label: 'Video Analysis' }, { view: 'signal-audio-view', label: 'Audio Coverage' }, { view: 'signal-image-analysis-view', label: 'Image Analysis' }] },
    { name: 'Map & Sectors', tabs: [{ view: 'nusapulse-map-view', label: 'Regional Map' }, { view: 'nusapulse-insights-view', label: 'Sector Analysis' }] },
    { name: 'Verify', tabs: [{ view: 'veritas-claim-view', label: 'Claim Check' }, { view: 'veritas-deepfake-view', label: 'Deepfake Detection' }, { view: 'veritas-cases-view', label: 'Case Files' }, { view: 'veritas-integrity-view', label: 'Risk summary' }] },
    { name: 'Reputation', tabs: [{ view: 'aegis-3r-view', label: '3R Watch' }, { view: 'aegis-reputation-view', label: 'Reputation Monitor' }, { view: 'aegis-scenario-view', label: 'Scenario Planner' }] },
    { name: 'Create', tabs: [{ view: 'amplify-campaign-view', label: 'Campaign Builder' }, { view: 'amplify-composer-view', label: 'Composer' }] },
    { name: 'Marketing Insights', tabs: [{ view: 'marketing-calendar-view', label: 'Content Calendar' }, { view: 'marketing-performance-view', label: 'Campaign Performance' }, { view: 'marketing-competitors-view', label: 'Competitors' }, { view: 'marketing-ideas-view', label: 'Audience & Ideas' }] },
    { name: 'Pitches & Media', tabs: [{ view: 'outreach-pitches-view', label: 'Pitch Board' }, { view: 'outreach-contacts-view', label: 'Media List' }] },
    { name: 'Objectives & Impact', tabs: [{ view: 'measure-objectives-view', label: 'Objectives & Report' }, { view: 'measure-indicators-view', label: 'Outcomes & Impact' }] },
    // Marketing leads the module: agency campaigns for clients. Campaigns & Tasks holds the same campaigns' tasks and approvals.
    { name: 'Marketing', tabs: [{ view: 'marketing-view', label: 'Marketing' }, { view: 'workspace-workflow-view', label: 'Campaigns & Tasks' }, { view: 'team-members-view', label: 'Members & Invites' }] },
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
