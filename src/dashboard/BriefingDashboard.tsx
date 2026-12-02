// The Executive Briefing, as a React 19 component styled with Tailwind 4.
//
// React draws the page: the header, the status line, the four KPI tiles and the cards in their rows. The live parts are still wired by
// index.tsx after React has committed the page, by element id: ApexCharts (#dash-trend-chart, #dash-net-chart, #dash-sector-chart), the
// Leaflet map (#dash-region-map), topics, voices, the AI summary, social buzz, document questions and the PDF export. So every id and
// the few class hooks those use (.dash-attention, .dash-headlines .dash-list, .kpi--alive, .kpi__detail) must stay as they are.
//
// HTML passed in as strings (alerts, the start checklist, headline lists, sparklines, badges) is built by index.tsx with escapeHtml already
// applied; it is inserted as it is. Nothing typed by a user reaches this component unescaped.
//
// Dark mode follows the app's own switch (html[data-theme="dark"]) through the app-dark: variant in src/tailwind.css, not the
// computer's setting, which is what the landing page's dark: utilities follow.

import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { GetStarted, type StartStep } from './GetStarted';
import type { Action, Level } from '../../dashboard-actions';
import { loadLayout, moveTo, saveLayout, sameOrder } from '../../dashboard-order';

export type Tone = 'good' | 'bad' | '';
/** Which coverage a number stands on: the filter that opens it, and what the link says. */
export interface Evidence { label: string; sentiment?: string; sector?: string }
export interface BriefingKpi { label: string; value: string; sub: string; detail: string; tone?: Tone; text?: boolean; sparkHtml?: string; icon: 'pulse' | 'stack' | 'alert' | 'bars'; attentionHtml?: string; evidence?: Evidence }
export interface BriefingProps {
    orgName: string; updatedAgo: string;
    canPull: boolean; autoToggleHtml: string;
    staleNote: string; noData: boolean; alertHtml: string;
    status: { k: string; label: string }; heroLine: string; stamp: string;
    /** What needs a decision, ranked and cut to four (dashboard-actions.ts). */
    actions: Action[];
    /** Runs a line's button: open the coverage behind it, open a screen, or pull the latest news. */
    onAction: (a: Action) => void;
    lead: { value: string; tone: Tone; sub: string; sparkHtml: string; mix: { label: string; key: 'pos' | 'neu' | 'neg'; n: number; pct: number }[]; tagged: number; evidence?: Evidence };
    kpis: BriefingKpi[];
    // The rule-based "this week" lines are not on the page any more (share of voice took that place); they still open the PDF report.
    watchHtml: string; otherCount: number;
    headlinesHtml: string; hideOther: boolean;
    estimateBadgeHtml: string; verifiedBadgeHtml: string;
    socialClientName: string | null; taggedPct: number; sourcesText: string;
    /** The setting-up steps, for the first-run walkthrough. `onStartGo` opens the view a step points at ('' means pull the news). */
    startSteps: StartStep[]; onStartGo: (view: string) => void;
    /** Opens the coverage a number stands on, filtered the way the tile says. */
    onEvidence: (e: Evidence) => void;
    /** The busiest day of the week when it had at least twice the usual (median) number of articles; null when no day stands out. */
    spike: { label: string; n: number; ratio: number } | null;
    /** The client whose share of voice is shown; index.tsx fills #dash-sov-body after the page is drawn. */
    sovClientName: string | null;
}

const html = (s: string) => ({ __html: s });

/** A plain card: one surface, one hairline, one radius. Everything on the page sits in one of these. */
function Card({ title, sub, aside, className = '', bodyClass = '', id, noPdf, children }: { title?: ReactNode; sub?: ReactNode; aside?: ReactNode; className?: string; bodyClass?: string; id?: string; noPdf?: boolean; children?: ReactNode }) {
    return (
        <section id={id} {...(noPdf ? { 'data-no-pdf': '' } : {})}
            className={`min-w-0 rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] app-dark:border-slate-800 app-dark:bg-slate-900 ${className}`}>
            {title !== undefined && (
                <header className="flex items-start justify-between gap-3 px-5 pt-4">
                    <div className="min-w-0">
                        <h3 className="m-0! text-[15px]! font-semibold! leading-snug text-slate-900 app-dark:text-slate-100">{title}</h3>
                        {sub && <p className="mt-0.5 mb-0 text-xs leading-relaxed text-slate-500 app-dark:text-slate-400">{sub}</p>}
                    </div>
                    {aside}
                </header>
            )}
            <div className={`px-5 pb-5 pt-3 ${bodyClass}`}>{children}</div>
        </section>
    );
}

const ICONS: Record<BriefingKpi['icon'], string> = {
    pulse: 'M3 12h4l3-8 4 16 3-8h4',
    stack: 'M4 7h16M4 12h16M4 17h10',
    alert: 'M12 8v5m0 3h.01M10.3 3.9 2.6 17.2A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0z',
    bars: 'M6 20V10m6 10V4m6 16v-7',
};
const toneText = (t?: Tone) => (t === 'good' ? 'text-teal-700 app-dark:text-teal-400' : t === 'bad' ? 'text-orange-700 app-dark:text-orange-400' : 'text-slate-900 app-dark:text-slate-50');

/** A tile is a way into the coverage behind its number: the whole tile opens it, and the link at the foot says so in words. */
function evidenceProps(label: string, ev: Evidence | undefined, open: (e: Evidence) => void) {
    if (!ev) return {};
    const go = (e: { target: EventTarget | null }) => { if (!(e.target as HTMLElement)?.closest('[data-goto]')) open(ev); };
    return {
        role: 'button', tabIndex: 0, 'data-evidence': ev.label, 'aria-label': `${label}. ${ev.label}`,
        onClick: go,
        onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e); } },
    } as const;
}
function EvidenceLink({ ev }: { ev?: Evidence }) {
    if (!ev) return null;
    return (
        <span aria-hidden="true" className="mt-auto inline-flex min-w-0 items-center gap-1 pt-2 text-xs font-medium text-amber-700 group-hover:underline app-dark:text-amber-400">
            <span className="min-w-0 truncate @max-[11rem]:hidden">{ev.label}</span>
            <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h13M12 5l7 7-7 7" /></svg>
        </span>
    );
}

function KpiTile({ k, onEvidence }: { k: BriefingKpi; onEvidence: (e: Evidence) => void }) {
    return (
        <div {...evidenceProps(k.label, k.evidence, onEvidence)} title={k.detail}
            className="kpi--alive @container group flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-2xl border border-slate-200/80 bg-white p-[clamp(0.5rem,1.3vw,1rem)] text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 app-dark:border-slate-800 app-dark:bg-slate-900 app-dark:hover:border-slate-700">
            <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-xs font-medium text-slate-500 app-dark:text-slate-400" title={k.label}>{k.label}</span>
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0 text-slate-400 app-dark:text-slate-500 @max-[9rem]:hidden" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[k.icon]} /></svg>
            </div>
            <div className="flex items-end justify-between gap-3">
                <span className={`${k.text ? 'line-clamp-2 break-words leading-tight [font-size:clamp(0.85rem,9cqi,1.25rem)]' : 'leading-none [font-size:clamp(1.15rem,13cqi,2rem)]'} min-w-0 font-semibold tracking-tight tabular-nums ${toneText(k.tone)}`}>{k.value}</span>
                {k.sparkHtml && <span className="shrink-0 opacity-80 @max-[13rem]:hidden" dangerouslySetInnerHTML={html(k.sparkHtml)} />}
            </div>
            <span className="text-xs leading-snug text-slate-500 @max-[9.5rem]:hidden app-dark:text-slate-400">{k.sub}</span>
            {k.attentionHtml === undefined && <EvidenceLink ev={k.evidence} />}
            {k.attentionHtml !== undefined && (
                // Needs attention lives in the Negative share tile: the share, then the negative headlines to open. data-goto marks it as its
                // own thing, so opening a headline does not also open the tile's evidence.
                <div className="dash-attention mt-2 max-h-40 min-h-0 overflow-y-auto overscroll-contain @max-[12rem]:hidden border-t border-slate-100 pt-2.5 pr-1 app-dark:border-slate-800" data-goto="">
                    <div className="mb-1.5 text-xs font-semibold text-slate-700 app-dark:text-slate-300">Needs attention</div>
                    <div id="dash-live-alerts" className="live-alerts" hidden aria-live="polite" />
                    <ul className="dash-list m-0 flex list-none flex-col gap-2 p-0 text-xs leading-snug" dangerouslySetInnerHTML={html(k.attentionHtml)} />
                </div>
            )}
            {k.attentionHtml !== undefined && <EvidenceLink ev={k.evidence} />}
        </div>
    );
}

const SENT_BG = { pos: 'bg-[#0d9488] app-dark:bg-[#0f9f92]', neu: 'bg-[#a3acb9] app-dark:bg-[#64748b]', neg: 'bg-[#e4572e] app-dark:bg-[#e8603a]' } as const;

function LeadTile({ lead, onEvidence }: { lead: BriefingProps['lead']; onEvidence: (e: Evidence) => void }) {
    return (
        <div {...evidenceProps('Net sentiment, last 7 days', lead.evidence, onEvidence)}
            title="Net sentiment is positive minus negative, as a share of tagged articles, from −100 to +100."
            className="kpi--alive @container group flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-2xl border border-slate-200/80 bg-white p-[clamp(0.5rem,1.3vw,1rem)] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-slate-300 app-dark:border-slate-800 app-dark:bg-slate-900 app-dark:hover:border-slate-700">
            <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-xs font-medium text-slate-500 app-dark:text-slate-400" title="Net sentiment, last 7 days">Net sentiment, last 7 days</span>
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0 text-slate-400 @max-[9rem]:hidden" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d={ICONS.pulse} /></svg>
            </div>
            <div className="flex items-end justify-between gap-3">
                <span className={`leading-none [font-size:clamp(1.15rem,13cqi,2rem)] font-semibold tracking-tight tabular-nums ${toneText(lead.tone)}`}>{lead.value}</span>
                {lead.sparkHtml && <span className="shrink-0 opacity-80 @max-[13rem]:hidden" dangerouslySetInnerHTML={html(lead.sparkHtml)} />}
            </div>
            <span className="text-xs leading-snug text-slate-500 @max-[9.5rem]:hidden app-dark:text-slate-400">{lead.sub}</span>
            {lead.tagged > 0 && (
                <>
                    <div className="mt-1 flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={lead.mix.map((m) => `${m.label} ${m.pct}%`).join(', ')}>
                        {lead.mix.filter((m) => m.n > 0).map((m) => <span key={m.key} className={SENT_BG[m.key]} style={{ width: `${m.pct}%` }} title={`${m.label}: ${m.n}`} />)}
                    </div>
                    {/* each part of the mix opens its own coverage, so "20% negative" is one click from the articles it counts */}
                    <ul className="m-0 flex list-none flex-wrap gap-x-3 gap-y-0.5 p-0 text-[11px] text-slate-600 @max-[11rem]:hidden app-dark:text-slate-300" data-goto="">
                        {lead.mix.map((m) => (
                            <li key={m.key}>
                                <button type="button" onClick={() => onEvidence({ label: `See the ${m.label.toLowerCase()} coverage`, sentiment: m.label })}
                                    className="flex items-center gap-1 rounded px-0.5 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500">
                                    <span className={`size-2 rounded-full ${SENT_BG[m.key]}`} />{m.label} {m.pct}% <span className="text-slate-400">({m.n})</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                </>
            )}
            <EvidenceLink ev={lead.evidence} />
        </div>
    );
}

// The status strap is light, and the dot is the signal: its colour and how hard it pulses say how much attention the week wants. Teal and a slow
// beat when it is going well, slate and the same slow beat at rest, amber and a quicker one while there is not enough to judge, red and a hard,
// wide beat when something needs looking at. Nothing is said by colour alone: the word beside the dot says the same thing. The word wears its
// colour with a ! because the app's older, unlayered stylesheet would otherwise win.
const STATUS_STYLE: Record<string, { accent: string; word: string; pulse: string }> = {
    good: { accent: 'bg-teal-600 text-teal-600 app-dark:bg-teal-400 app-dark:text-teal-400', word: 'text-teal-800! app-dark:text-teal-300!', pulse: 'dash-pulse dash-pulse--calm' },
    stable: { accent: 'bg-slate-500 text-slate-500 app-dark:bg-slate-400 app-dark:text-slate-400', word: 'text-slate-700! app-dark:text-slate-300!', pulse: 'dash-pulse dash-pulse--calm' },
    collecting: { accent: 'bg-amber-500 text-amber-500 app-dark:bg-amber-400 app-dark:text-amber-400', word: 'text-amber-800! app-dark:text-amber-300!', pulse: 'dash-pulse dash-pulse--soon' },
    watch: { accent: 'bg-red-600 text-red-600 app-dark:bg-orange-500 app-dark:text-orange-500', word: 'text-red-800! app-dark:text-orange-300!', pulse: 'dash-pulse dash-pulse--urgent' },
};

// One row of up to four lines, most urgent first. The level is a word as well as a colour — "Act now", "Watch", "Note", "All clear" — so the
// order never depends on telling vermilion from amber. Each line says what it stands on and has one button that opens the evidence.
const LEVEL_STYLE: Record<Level, { word: string; bar: string; tag: string }> = {
    act: { word: 'Act now', bar: 'bg-orange-600', tag: 'text-orange-800 app-dark:text-orange-300' },
    watch: { word: 'Watch', bar: 'bg-amber-500', tag: 'text-amber-800 app-dark:text-amber-300' },
    note: { word: 'Note', bar: 'bg-slate-400', tag: 'text-slate-600 app-dark:text-slate-300' },
    clear: { word: 'All clear', bar: 'bg-teal-600', tag: 'text-teal-800 app-dark:text-teal-300' },
};

// as many columns as there are lines, so one line is a banner and four are a row, never a lone card in a quarter of the width
const COLS: Record<number, string> = { 1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-2 xl:grid-cols-3', 4: 'sm:grid-cols-2 xl:grid-cols-4' };

function ActionQueue({ actions, onAction }: { actions: Action[]; onAction: (a: Action) => void }) {
    return (
        <section aria-labelledby="dash-actions-title" data-no-pdf>
            <h3 id="dash-actions-title" className="m-0! mb-2! text-sm! font-semibold! text-slate-700! app-dark:text-slate-300!">What needs you</h3>
            <ul className={`m-0 grid list-none grid-cols-1 gap-3 p-0 ${COLS[Math.min(actions.length, 4)]}`}>
                {actions.map((a, i) => {
                    const st = LEVEL_STYLE[a.level];
                    return (
                        <li key={i} className="relative flex min-w-0 flex-col gap-1.5 overflow-hidden rounded-2xl border border-slate-200 bg-white py-3.5 pr-4 pl-5 app-dark:border-slate-800 app-dark:bg-slate-900">
                            <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1.5 ${st.bar}`} />
                            <span className={`text-[11px] font-bold tracking-wider uppercase ${st.tag}`}>{st.word}</span>
                            <strong className="text-sm leading-snug text-slate-900 app-dark:text-slate-100">{a.title}</strong>
                            <span className="text-xs leading-snug text-slate-600 app-dark:text-slate-400">{a.why}</span>
                            <button type="button" onClick={() => onAction(a)} data-action={a.target.kind}
                                className="mt-auto self-start pt-1 text-xs font-semibold text-amber-700! underline underline-offset-2 app-dark:text-amber-400!">{a.cta} →</button>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

const btn = 'inline-flex h-9 items-center gap-1.5 rounded-lg border px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500';
// The app's older stylesheet (unlayered) colours every button, and unlayered rules beat Tailwind's layered utilities, so the colours that
// must hold are marked important (the ! suffix).
const btnQuiet = `${btn} border-slate-200! bg-white! text-slate-700! hover:bg-slate-50! app-dark:border-slate-700! app-dark:bg-slate-900! app-dark:text-slate-200! app-dark:hover:bg-slate-800!`;
const btnMain = `${btn} border-slate-900! bg-slate-900! text-white! hover:bg-slate-700! app-dark:border-amber-400! app-dark:bg-amber-400! app-dark:text-slate-950! app-dark:hover:bg-amber-300!`;
const label = 'text-xs font-semibold text-slate-700 app-dark:text-slate-300';

// ---- Arranging ----
// Every section of the briefing, and each of the four key numbers, can be moved by the person using it. The page stays as it was until
// they choose "Arrange"; then each piece shows a handle. Three ways to move one, so nobody is left out: drag the handle with a pointer,
// use the arrow buttons from the keyboard or a touch screen (drag and drop does not work on touch), or reset to the default order.
// The order is kept in this browser only (see dashboard-order.ts).
export const BLOCK_IDS = ['actions', 'kpis', 'map', 'social', 'charts', 'insights', 'headlines'] as const;
export const KPI_IDS = ['net', 'articles', 'negative', 'sector'] as const;
const BLOCK_LABEL: Record<string, string> = {
    actions: 'What needs you', kpis: 'Key numbers', social: 'Keywords and social buzz', map: 'Where the coverage is',
    charts: 'Tone and sectors', insights: 'Share of voice and summary', headlines: 'Headlines',
};
const KPI_LABEL: Record<string, string> = { net: 'Net sentiment', articles: 'Articles', negative: 'Negative share', sector: 'Top sector' };

type Drag = { kind: 'block' | 'kpi'; id: string } | null;

function Slot({ kind, id, label, pos, count, horizontal, editing, drag, onMove, children }: {
    kind: 'block' | 'kpi'; id: string; label: string; pos: number; count: number; horizontal?: boolean; editing: boolean;
    drag: { current: Drag }; onMove: (id: string, to: number) => void; children: ReactNode;
}) {
    const [over, setOver] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const [prev, next] = horizontal ? ['left', 'right'] : ['up', 'down'];
    const arrow = 'grid size-7 place-items-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-35 app-dark:border-slate-600 app-dark:bg-slate-800 app-dark:text-slate-200';
    // ONE structure in both modes: the wrapper is always the same element and `children` always sits at the same position inside it. When
    // the handle appears or goes, React then keeps the section's own DOM, and the chart or map drawn into it is not thrown away. (A
    // different shape per mode would remount the children and leave an empty box where the chart was.)
    return (
        <div ref={ref} data-slot={id} {...(editing ? { 'data-no-pdf': true } : {})}
            onDragOver={editing ? (e) => { if (drag.current && drag.current.kind === kind && drag.current.id !== id) { e.preventDefault(); setOver(true); } } : undefined}
            onDragLeave={editing ? () => setOver(false) : undefined}
            onDrop={editing ? (e) => { e.preventDefault(); setOver(false); if (drag.current && drag.current.kind === kind) onMove(drag.current.id, pos); drag.current = null; } : undefined}
            className={`flex min-w-0 flex-col ${kind === 'kpi' ? '[&>*:last-child]:flex-1' : ''} ${editing ? `gap-1 rounded-2xl outline-2 outline-dashed outline-offset-2 ${over ? 'outline-amber-500 bg-amber-50/60 app-dark:bg-amber-950/30' : 'outline-slate-300 app-dark:outline-slate-600'}` : ''}`}>
            {editing ? (
                <div className="flex items-center gap-1 text-xs text-slate-600 app-dark:text-slate-300">
                    <span draggable aria-hidden="true" title={`Drag to move ${label}`}
                        onDragStart={(e) => { drag.current = { kind, id }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); if (ref.current) e.dataTransfer.setDragImage(ref.current, 16, 16); }}
                        onDragEnd={() => { drag.current = null; setOver(false); }}
                        className="grid h-7 cursor-grab place-items-center rounded-md border border-slate-300 bg-white px-1.5 font-bold tracking-tighter select-none active:cursor-grabbing app-dark:border-slate-600 app-dark:bg-slate-800">⋮⋮</span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{label}</span>
                    <button type="button" className={arrow} disabled={pos === 0} onClick={() => onMove(id, pos - 1)} aria-label={`Move ${label} ${prev}`}>{horizontal ? '‹' : '↑'}</button>
                    <button type="button" className={arrow} disabled={pos === count - 1} onClick={() => onMove(id, pos + 1)} aria-label={`Move ${label} ${next}`}>{horizontal ? '›' : '↓'}</button>
                </div>
            ) : null}
            {children}
        </div>
    );
}

// The four key numbers by id. A tile with nothing behind it (fewer than three KPIs supplied) is simply absent.
function tiles_for(p: BriefingProps, onEvidence: (e: Evidence) => void = () => {}): Record<string, ReactNode> {
    const out: Record<string, ReactNode> = { net: <LeadTile lead={p.lead} onEvidence={onEvidence} /> };
    (['articles', 'negative', 'sector'] as const).forEach((id, i) => { if (p.kpis[i]) out[id] = <KpiTile k={p.kpis[i]} onEvidence={onEvidence} />; });
    return out;
}

export function BriefingDashboard(p: BriefingProps) {
    const st = STATUS_STYLE[p.status.k] || STATUS_STYLE.stable;

    // ---- the person's arrangement ----
    const defaultBlocks = BLOCK_IDS as readonly string[], defaultKpis = KPI_IDS as readonly string[];
    const store = (() => { try { return window.localStorage; } catch { return null; } })();
    const [layout, setLayout] = useState(() => loadLayout(defaultBlocks, defaultKpis, store));
    const [editing, setEditing] = useState(false);
    const [said, setSaid] = useState('');
    const drag = useRef<Drag>(null);
    const firstRun = useRef(true);

    const visibleBlocks = defaultBlocks;
    const kpiIds = layout.kpis.filter((id) => !!tiles_for(p)[id]);
    const tiles = tiles_for(p, p.onEvidence);

    const commit = (next: typeof layout, said: string) => {
        setLayout(next);
        setSaid(saveLayout(next, defaultBlocks, defaultKpis, store) ? said : `${said} This browser would not keep the order, so it will be lost when you leave.`);
    };
    const moveBlock = (id: string, to: number) => {
        const next = moveTo(layout.blocks, visibleBlocks, id, to);
        if (!sameOrder(next, layout.blocks)) commit({ ...layout, blocks: next }, `${BLOCK_LABEL[id]} moved to position ${to + 1} of ${visibleBlocks.length}.`);
    };
    const moveKpi = (id: string, to: number) => {
        const next = moveTo(layout.kpis, kpiIds, id, to);
        if (!sameOrder(next, layout.kpis)) commit({ ...layout, kpis: next }, `${KPI_LABEL[id]} moved to position ${to + 1} of ${kpiIds.length}.`);
    };
    const isDefault = sameOrder(layout.blocks, defaultBlocks) && sameOrder(layout.kpis, defaultKpis);
    const reset = () => commit({ blocks: [...defaultBlocks], kpis: [...defaultKpis] }, 'Layout reset to the default order.');

    // A moved section keeps its own DOM node, so its chart or map is not rebuilt, but a map needs telling its box has changed place and the
    // charts re-measure on a resize event.
    useEffect(() => {
        if (firstRun.current) { firstRun.current = false; return; }
        const t = setTimeout(() => {
            ((window as any).__dashMaps || []).forEach((m: any) => { try { m.resize(); } catch { /* gone */ } });
            window.dispatchEvent(new Event('resize'));
        }, 60);
        return () => clearTimeout(t);
    }, [layout]);

    const top = (
        <>
            {/* header */}
            <div className="flex flex-wrap items-end justify-between gap-3 pb-1">
                <div className="min-w-0">
                    <h2 className="m-0! text-2xl! font-semibold! tracking-tight">Executive Briefing</h2>
                    <p className="mt-1 mb-0 text-sm text-slate-500 app-dark:text-slate-400">{p.orgName ? `${p.orgName} · ` : ''}News coverage from the last 7 days{p.updatedAgo ? `, updated ${p.updatedAgo}` : ''}.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2" data-no-pdf>
                    <span dangerouslySetInnerHTML={html(p.autoToggleHtml)} />
                    {/* Arrange is where the layout can be changed; it only shows handles, it never moves anything by itself */}
                    {editing && <button type="button" className={btnQuiet} onClick={reset} disabled={isDefault}>Reset layout</button>}
                    <button type="button" className={`${btnQuiet} ${editing ? 'border-amber-500! bg-amber-50!' : ''}`} aria-pressed={editing} onClick={() => setEditing(!editing)}
                        title="Move the sections and the four numbers into the order you prefer. Kept in this browser only.">{editing ? 'Done arranging' : 'Arrange'}</button>
                    <button id="dash-export-pdf" type="button" className={btnQuiet}>Export PDF</button>
                    <button id="dash-pull-button" type="button" className={btnMain}
                        title={p.canPull ? 'Collect the latest news now' : 'Show the newest stored coverage. News is collected automatically every 30 minutes.'}>
                        {p.canPull ? 'Pull latest' : 'Refresh'}
                    </button>
                </div>
            </div>

            {p.staleNote && <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 app-dark:border-amber-900 app-dark:bg-amber-950/40 app-dark:text-amber-200">{p.staleNote}</div>}
            {p.noData && <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm app-dark:border-slate-800 app-dark:bg-slate-900"><strong>No coverage collected yet.</strong> Select <em>Pull latest</em> to fetch Malaysian news.</div>}
            {p.alertHtml && <div dangerouslySetInnerHTML={html(p.alertHtml)} />}

            {/* the state of the week, in the colour of how much attention it wants: a rule over the stored coverage. The scrolling headlines
                moved to the landing page, where they are real links to the outlets' articles. */}
            <div title="A rule over the stored coverage, not an AI opinion. Tags are AI-made and can be wrong."
                className="dash-strap relative flex items-center gap-3 overflow-hidden rounded-xl border border-slate-200 bg-white py-2.5 pr-4 pl-5 text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.05)] app-dark:border-slate-700 app-dark:bg-slate-950 app-dark:text-slate-100">
                <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1.5 ${st.accent}`} />
                <span className="flex shrink-0 items-center gap-2">
                    <span aria-hidden="true" className={`size-2.5 rounded-full ${st.accent} ${st.pulse}`} />
                    <span className={`text-[11px] font-bold tracking-wider uppercase ${st.word}`}>{p.status.label}</span>
                </span>
                <span aria-hidden="true" className="h-4 w-px shrink-0 bg-slate-900 opacity-15 app-dark:bg-slate-100 app-dark:opacity-25" />
                <p role="status" className="m-0 min-w-0 flex-1 truncate text-sm text-slate-800 app-dark:text-white" title={p.heroLine}>{p.heroLine}</p>
                <time className="hidden shrink-0 text-xs tabular-nums text-slate-500 sm:block app-dark:text-slate-300">{p.stamp}</time>
            </div>

            {/* first visit only: the remaining steps one at a time, as a dialog. The persistent "Get started" card was removed. */}
            <GetStarted steps={p.startSteps} onGo={p.onStartGo} onDone={() => { /* nothing else to update */ }} />
        </>
    );

    const blocks: Record<string, ReactNode> = {
        actions: (
            <>
            {/* what needs a decision, before any number */}
            <ActionQueue actions={p.actions} onAction={p.onAction} />
            </>
        ),
        kpis: (
            <>
            {/* the four headline numbers, as four slots: one row at every width, in the order the person chose */}
            <div className="grid grid-cols-4 gap-[clamp(0.4rem,1.2vw,1rem)]" data-kpi-row>
                {kpiIds.map((id, i) => (
                    <Slot key={id} kind="kpi" id={id} label={KPI_LABEL[id]} pos={i} count={kpiIds.length} horizontal editing={editing} drag={drag} onMove={moveKpi}>
                        {tiles[id]}
                    </Slot>
                ))}
            </div>
            </>
        ),
        map: (
            <>
            {/* where the coverage is: the full width directly under the numbers; the keywords of the day sit in their own card just below */}
            <Card className="overflow-hidden" bodyClass="p-0!" title="Where the coverage is"
                sub="Each circle is a region: bigger means more articles in the last 7 days; teal leans positive, vermilion leans negative. Choose one to open its headlines and fly into its main city in 3D." noPdf>
                <div className="mt-3 flex flex-col border-t border-slate-100 app-dark:border-slate-800">
                    {/* Two panes, because the two halves of the country are 700 km apart and one map of both is mostly sea. A region's
                        numbers and headlines open in the map's own popup, so the card stays the map. */}
                    <div className="relative grid min-w-0 grid-cols-1 [--dash-map-h:clamp(240px,34vw,560px)] sm:grid-cols-[1fr_1.35fr]" data-map-row>
                        <div id="dash-region-map" className="h-[var(--dash-map-h)] w-full min-w-0" />
                        <div id="dash-region-map-east" className="h-[var(--dash-map-h)] w-full min-w-0 border-t border-white/40 sm:border-t-0 sm:border-l" />
                        <span className="pointer-events-none absolute bottom-1 left-2 z-10 rounded bg-black/45 px-1.5 py-0.5 text-[10px] text-white">Peninsular Malaysia · Sabah, Sarawak &amp; Labuan</span>
                    </div>
                </div>
            </Card>
            </>
        ),
        social: (
            <>
            {/* The keywords of the day, in a square card that floats: lifted off the page by a soft shadow, drifting a few pixels, with the
                words themselves drifting inside it. Beside it, Social buzz. The card holds still, and so do the words, for anyone who has
                asked for less motion. */}
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
            <aside className="dash-keywords relative flex aspect-square w-full max-w-[26rem] min-w-0 flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-[0_22px_44px_-20px_rgba(15,23,42,0.4),0_2px_6px_rgba(15,23,42,0.06)] app-dark:border-slate-700 app-dark:bg-slate-900" aria-labelledby="dash-keywords-title" data-no-pdf>
                <div className="flex items-center gap-2">
                    <h4 id="dash-keywords-title" className="m-0! text-sm! font-semibold! text-slate-900 app-dark:text-slate-100">Keywords of the day</h4>
                    <span dangerouslySetInnerHTML={html(p.verifiedBadgeHtml)} />
                </div>
                <p className="mt-0.5 mb-2 text-xs text-slate-500 app-dark:text-slate-400">The words and names in the last 24 hours of headlines. Bigger means more headlines; choose one to search the coverage.</p>
                <div id="dash-topics-body" className="dash-topics__cloud min-h-0 flex-1 overflow-y-auto" aria-live="polite"><p className="m-0 text-sm text-slate-500">Reading today's headlines…</p></div>
            </aside>
            {/* Social buzz, in the place the briefing's own figures leave off: the news above is Malaysian and stored; this is worldwide
                social, checked only when asked because each check costs a credit. */}
            <Card noPdf
                title={<span className="inline-flex items-center gap-2">Social buzz
                    <span className="text-[11px] font-normal text-slate-400">by</span>
                    <img src="/logos/lunarcrush-dark.svg" alt="LunarCrush" className="inline h-3.5 w-auto app-dark:hidden" width={60} height={14} />
                    <img src="/logos/lunarcrush-white.svg" alt="LunarCrush" className="hidden h-3.5 w-auto app-dark:inline" width={60} height={14} /></span>}
                sub={p.socialClientName
                    ? `Worldwide posts that mention “${p.socialClientName}” on X, TikTok, YouTube, Reddit and news. Worldwide data, so check it is really about this client.`
                    : 'Worldwide posts about a client, across X, TikTok, YouTube, Reddit and news.'}
                aside={p.socialClientName ? <button id="dash-social-go" type="button" className={`${btnQuiet} shrink-0`} data-no-pdf>Check social buzz</button> : undefined}>
                <div id="dash-social-body" className="text-sm">
                    {p.socialClientName
                        ? <p className="m-0 text-slate-500 app-dark:text-slate-400">Each check uses one credit and is reused for 30 minutes, so it runs when you ask for it.</p>
                        : <p className="m-0 text-slate-500">Choose a client in the header to see its social buzz.</p>}
                </div>
            </Card>
            </div>
            </>
        ),
        charts: (
            <>
            {/* two questions, one row: is the tone shifting, and where is it worst */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
                <Card className="lg:col-span-3" title="Is the tone shifting?" sub="Tagged articles per day, split by how they lean. Column height is the volume."
                    aside={p.spike ? <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 app-dark:bg-amber-950 app-dark:text-amber-300" title="A day with at least twice the usual number of articles">Spike: {p.spike.label}</span> : undefined}>
                    <div id="dash-trend-chart" className="-mx-1" />
                </Card>
                <Card className="lg:col-span-2" title="Where is it worst?" sub="Net sentiment by sector: left of the line is negative, right is positive.">
                    <div id="dash-sector-chart" className="-mx-1" />
                    <p className="mt-1 mb-0 text-xs text-slate-500 app-dark:text-slate-400">The number in brackets is the tagged articles it rests on. Sectors with fewer than 5 are left out.{p.otherCount > 0 ? ` Not shown either: ${p.otherCount} general-news article${p.otherCount === 1 ? '' : 's'} tagged “Other”.` : ''}</p>
                </Card>
            </div>
            </>
        ),
        insights: (
            <>
            {/* where the client stands against its competitors, what the week says, and by sector */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                <Card title="Share of voice" sub={p.sovClientName ? `${p.sovClientName} against the competitors in its watchlist, last 7 days.` : 'A client against its competitors, last 7 days.'}>
                    <div id="dash-sov-body" className="text-sm">
                        <p className="m-0 text-slate-500 app-dark:text-slate-400">{p.sovClientName ? 'Loading…' : 'Choose a client in the header to compare it with its competitors.'}</p>
                    </div>
                </Card>
                <Card title={<>AI summary of the week <span dangerouslySetInnerHTML={html(p.estimateBadgeHtml)} /></>} sub="Written by an AI model from the stored headlines. Check the sources before acting.">
                    <div id="dash-ai-summary" className="text-sm leading-relaxed text-slate-700 app-dark:text-slate-300"><p className="m-0 text-slate-500">Loading…</p></div>
                </Card>
                <Card className="md:col-span-2 xl:col-span-1" title="Who is writing" sub="Every stored article by outlet, last 7 days.">
                    <div id="dash-outlet-chart" className="-mx-1" />
                </Card>
            </div>
            </>
        ),
        headlines: (
            <>
            {/* the headlines, with who is writing, social buzz and how the numbers are made beside them */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <Card className="dash-headlines lg:col-span-2" title="Latest headlines"
                    aside={<label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs text-slate-600 app-dark:text-slate-300"><input type="checkbox" id="dash-hide-other" defaultChecked={p.hideOther} className="size-3.5 accent-slate-900" /> Hide “Other”</label>}>
                    <ul className="dash-list m-0 flex list-none flex-col gap-3 p-0 text-sm" dangerouslySetInnerHTML={html(p.headlinesHtml || '<li class="text-secondary">Nothing yet.</li>')} />
                </Card>
                <div className="flex min-w-0 flex-col gap-4 self-start">
                    <Card title="Top voices this week" sub="The outlets writing most, by sector.">
                        <div id="dash-voices-body" className="text-sm"><p className="m-0 text-slate-500">Loading…</p></div>
                    </Card>
                    <Card title="Coverage & trust">
                        <dl className="m-0 grid gap-2.5 text-sm">
                            {[['News', 'RSS feeds from Malaysian outlets, plus GNews headlines in English, Chinese and Tamil when it is enabled. Malay-language coverage comes from RSS only.'],
                              ['Social', 'Social posts are not counted on this page.'],
                              ['AI-tagged', `${p.taggedPct}% of articles`],
                              ['Top sources', p.sourcesText || 'None yet']].map(([t, v]) => (
                                <div key={t}><dt className="text-xs font-semibold text-slate-500 app-dark:text-slate-400">{t}</dt><dd className="m-0 text-slate-700 app-dark:text-slate-300">{v}</dd></div>
                            ))}
                        </dl>
                        <p className="mt-3 mb-0 text-xs text-slate-500 app-dark:text-slate-400">Tags are assigned by AI from headlines. How it works is under Measure, Methodology &amp; Ethics.</p>
                    </Card>
                </div>
            </div>
            </>
        ),
    };

    return (
        <div id="dash-export-content" className="mx-auto flex w-full max-w-[1400px] flex-col gap-4 text-slate-900 app-dark:text-slate-100">
            {top}
            {layout.blocks.filter((id) => visibleBlocks.includes(id)).map((id, i, all) => (
                <Slot key={id} kind="block" id={id} label={BLOCK_LABEL[id]} pos={i} count={all.length} editing={editing} drag={drag} onMove={moveBlock}>
                    {blocks[id]}
                </Slot>
            ))}
            <div className="sr-only" aria-live="polite" data-no-pdf>{said}</div>
        </div>
    );
}
