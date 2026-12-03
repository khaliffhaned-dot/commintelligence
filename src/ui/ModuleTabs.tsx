// The tab bar of a module (related screens under one menu row), as a React component styled with Tailwind.
// It listens for the app's "prvail:view" event, shows the tabs of the module that holds the open screen, and clicks the matching menu row to
// change screen, so the existing screen code is untouched. Arrow keys move between tabs.
import { useEffect, useRef, useState } from 'react';
import { moduleOf } from '../../modules';

export function ModuleTabs({ initialView = '' }: { initialView?: string }) {
    const [view, setView] = useState(initialView);
    const bar = useRef<HTMLDivElement>(null);
    const m = moduleOf(view);

    useEffect(() => {
        const on = (e: Event) => setView(((e as CustomEvent).detail && (e as CustomEvent).detail.view) || '');
        document.addEventListener('prvail:view', on);
        return () => document.removeEventListener('prvail:view', on);
    }, []);

    // the host element in the page is hidden until a module is open
    useEffect(() => { const host = document.getElementById('module-tabs'); if (host) host.hidden = !m; }, [m]);

    if (!m) return null;
    const go = (target: string) => document.querySelector<HTMLElement>(`.sub-nav-item[data-view="${target}"]`)?.click();
    const onKey = (e: React.KeyboardEvent, i: number) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        const next = m.tabs[(i + (e.key === 'ArrowRight' ? 1 : m.tabs.length - 1)) % m.tabs.length];
        go(next.view);
        requestAnimationFrame(() => bar.current?.querySelector<HTMLElement>(`[data-view="${next.view}"]`)?.focus());
    };

    return (
        <div ref={bar} aria-label={m.name} className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-(--border-color) bg-(--surface-light) p-1 max-sm:w-full">
            {m.tabs.map((t, i) => {
                const on = t.view === view;
                return (
                    <button key={t.view} type="button" role="tab" data-view={t.view} aria-selected={on} tabIndex={on ? 0 : -1}
                        onClick={() => go(t.view)} onKeyDown={(e) => onKey(e, i)}
                        className={'min-h-9 flex-none cursor-pointer whitespace-nowrap rounded-[9px] border-0 px-3.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--app-accent) ' +
                            (on ? 'bg-(--app-accent) font-semibold text-(--app-accent-text)' : 'bg-transparent font-medium text-(--text-primary) hover:bg-(--app-accent)/10')}>
                        {t.label}
                    </button>
                );
            })}
        </div>
    );
}
