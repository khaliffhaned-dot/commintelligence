// Making the AMEC measurement screens easier: ready-made objectives, and a short checklist that says what to do next. No browser in here, so it can be tested alone.

export interface ObjectiveTemplate { id: string; label: string; why: string; name: string; metric: string; comparator: 'atleast' | 'atmost'; target: number; days: number }

/** One-click starting points. Each fills the form; the person can still change anything before adding it. */
export const OBJECTIVE_TEMPLATES: ObjectiveTemplate[] = [
    { id: 'seen', label: 'Be seen', why: 'Enough coverage to be noticed', name: 'Reach at least 30 articles a month', metric: 'volume', comparator: 'atleast', target: 30, days: 30 },
    { id: 'liked', label: 'Be liked', why: 'More praise than criticism', name: 'Keep net sentiment at +20 or better', metric: 'net_sentiment', comparator: 'atleast', target: 20, days: 30 },
    { id: 'lead', label: 'Lead the conversation', why: 'The biggest share of voice against competitors', name: 'Hold at least 40% share of voice', metric: 'share_of_voice', comparator: 'atleast', target: 40, days: 30 },
    { id: 'safe', label: 'Avoid backlash', why: 'Keep negative coverage small', name: 'Keep negative coverage under 20%', metric: 'negative_share', comparator: 'atmost', target: 20, days: 30 },
];

export interface StepInput { needsWatchlist?: boolean; objectives: number; articles: number; reviewed?: number; snapshots?: number }
export interface Step { id: string; label: string; hint: string; done: boolean; target: string }

/** The five things that make a measurement report worth trusting, in order, and which are done. `target` is the id of the control that does it. */
export function measureSteps(i: StepInput): Step[] {
    return [
        { id: 'watchlist', label: 'Say what to look for', hint: 'Add the client\'s brand names so coverage can be found.', done: !i.needsWatchlist, target: 'measure-go-coverage' },
        { id: 'objective', label: 'Set an objective', hint: 'Pick a starting point below, or write your own.', done: i.objectives > 0, target: 'obj-name' },
        { id: 'coverage', label: 'Collect coverage', hint: 'Coverage appears as news is collected. Load history for older stories.', done: i.articles > 0, target: 'measure-load-history' },
        { id: 'review', label: 'Check the AI tags', hint: 'Confirm or correct a few sentiment tags in Client Coverage so the numbers rest on your judgement.', done: (i.reviewed || 0) > 0, target: 'measure-go-coverage' },
        { id: 'snapshot', label: 'Save a dated snapshot', hint: 'Keep a record you can show later, and have an owner approve it.', done: (i.snapshots || 0) > 0, target: 'snapshot-save' },
    ];
}
export const nextStep = (steps: Step[]) => steps.find((s) => !s.done) || null;
export const progress = (steps: Step[]) => ({ done: steps.filter((s) => s.done).length, total: steps.length });

/** A short, stable fingerprint of a snapshot's content (first 12 hex characters of its SHA-256), for the approval record. */
export const shortFingerprint = (hex: string | null | undefined) => (hex ? String(hex).slice(0, 12) : '');
