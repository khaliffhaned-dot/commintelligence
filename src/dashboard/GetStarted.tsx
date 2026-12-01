// The first-run walkthrough: the steps a new workspace still has to do, one at a time, in a dialog over the briefing.
//
// It opens once, for a person who has never seen it (prvail.dash.start.tour in this browser) and still has a step left. Finishing it,
// skipping it, pressing Escape or clicking an action all close it for good, so it never interrupts a second visit. The same steps stay on
// the page in the "Get started" card, which is where a person who skipped the dialog picks them up again.

import { useEffect, useRef, useState } from 'react';

export interface StartStep { done: boolean; text: string; hint: string; go: string; cta: string }
export interface GetStartedProps { steps: StartStep[]; onGo: (view: string) => void; onDone: () => void }

const TOUR_KEY = 'prvail.dash.start.tour';
const seen = () => { try { return localStorage.getItem(TOUR_KEY) === '1'; } catch { return true; } }; // storage blocked: treat as seen, never nag
const markSeen = () => { try { localStorage.setItem(TOUR_KEY, '1'); } catch { /* the choice just is not remembered */ } };

export function GetStarted({ steps, onGo, onDone }: GetStartedProps) {
    const todo = steps.map((s, i) => ({ ...s, i })).filter((s) => !s.done);
    const [open, setOpen] = useState(() => todo.length > 0 && !seen());
    const [at, setAt] = useState(0);
    const ref = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const dlg = ref.current;
        if (!dlg) return;
        if (open && !dlg.open) dlg.showModal();
        if (!open && dlg.open) dlg.close();
    }, [open]);

    if (!todo.length) return null;
    const close = () => { markSeen(); setOpen(false); onDone(); };
    const step = todo[Math.min(at, todo.length - 1)];
    const last = at >= todo.length - 1;

    return (
        <dialog ref={ref} onCancel={(e) => { e.preventDefault(); close(); }} aria-labelledby="gs-title"
            className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/40 app-dark:border-slate-700 app-dark:bg-slate-900 app-dark:text-slate-100">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 pt-5 pb-4 app-dark:border-slate-800">
                <div className="min-w-0">
                    <p className="m-0 text-xs font-semibold tracking-wide text-amber-700 app-dark:text-amber-400">Step {at + 1} of {todo.length}</p>
                    <h2 id="gs-title" className="m-0! mt-1 text-xl! font-semibold! tracking-tight">{step.text}</h2>
                    <p className="mt-1.5 mb-0 text-sm leading-relaxed text-slate-600 app-dark:text-slate-300">{step.hint}</p>
                </div>
                <button type="button" onClick={close} aria-label="Close" className="-mt-1 shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 app-dark:hover:bg-slate-800">
                    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
                </button>
            </div>

            {/* every step, so the whole path is visible, with the one being explained marked */}
            <ol className="m-0 flex list-none flex-col gap-2 px-6 py-4">
                {steps.map((s, i) => {
                    const now = i === step.i;
                    return (
                        <li key={s.text} className={`flex items-center gap-2.5 text-sm ${s.done ? 'text-slate-400 line-through app-dark:text-slate-500' : now ? 'font-medium text-slate-900 app-dark:text-slate-100' : 'text-slate-500 app-dark:text-slate-400'}`}>
                            <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full border text-[11px] ${s.done ? 'border-teal-600 bg-teal-600 text-white' : now ? 'border-amber-500 text-amber-700 app-dark:text-amber-400' : 'border-slate-300 text-slate-400 app-dark:border-slate-600'}`}>{s.done ? '✓' : i + 1}</span>
                            {s.text}{s.done && <span className="sr-only"> (done)</span>}
                        </li>
                    );
                })}
            </ol>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-2xl border-t border-slate-100 bg-slate-50 px-6 py-4 app-dark:border-slate-800 app-dark:bg-slate-950">
                <button type="button" onClick={close} className="rounded-lg px-2 py-1 text-sm text-slate-500 underline underline-offset-2 hover:text-slate-800 app-dark:text-slate-400 app-dark:hover:text-slate-200">Skip for now</button>
                <div className="flex items-center gap-2">
                    {!last && <button type="button" onClick={() => setAt(at + 1)} className="h-9 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-100 app-dark:border-slate-700 app-dark:bg-slate-900 app-dark:text-slate-200">Next step</button>}
                    <button type="button" onClick={() => { close(); onGo(step.go); }}
                        className="h-9 rounded-lg bg-slate-900 px-3.5 text-sm font-medium text-white hover:bg-slate-700 app-dark:bg-amber-400 app-dark:text-slate-950 app-dark:hover:bg-amber-300">{step.cta}</button>
                </div>
            </div>
        </dialog>
    );
}
