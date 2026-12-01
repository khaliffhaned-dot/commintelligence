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

import { useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { GetStarted, type StartStep } from './GetStarted';

export type Tone = 'good' | 'bad' | '';
/** Which coverage a number stands on: the filter that opens it, and what the link says. */
export interface Evidence { label: string; sentiment?: string; sector?: string }
export interface BriefingKpi { label: string; value: string; sub: string; detail: string; tone?: Tone; text?: boolean; sparkHtml?: string; icon: 'pulse' | 'stack' | 'alert' | 'bars'; attentionHtml?: string; evidence?: Evidence }
export interface BriefingProps {
    orgName: string; updatedAgo: string;
    canPull: boolean; autoToggleHtml: string;
    staleNote: string; noData: boolean; alertHtml: string; startHtml: string;
    status: { k: string; label: string }; heroLine: string; stamp: string;
    /** The lines that slide past in the ticker: how coverage stands, then the day's headlines. `icon` is the outlet's own favicon,
     *  served from the article's own domain, and `source` is its name, shown instead when that icon does not load. */
    ticker: TickerLine[];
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
        <span aria-hidden="true" className="mt-auto inline-flex items-center gap-1 pt-2 text-xs font-medium text-amber-700 group-hover:underline app-dark:text-amber-400">
            {ev.label}
            <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h13M12 5l7 7-7 7" /></svg>
        </span>
    );
}

function KpiTile({ k, onEvidence }: { k: BriefingKpi; onEvidence: (e: Evidence) => void }) {
    return (
        <div {...evidenceProps(k.label, k.evidence, onEvidence)} title={k.detail}
            className="kpi--alive group flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-2xl border border-slate-200/80 bg-white p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 app-dark:border-slate-800 app-dark:bg-slate-900 app-dark:hover:border-slate-700">
            <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 app-dark:text-slate-400">{k.label}</span>
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0 text-slate-400 app-dark:text-slate-500" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[k.icon]} /></svg>
            </div>
            <div className="flex items-end justify-between gap-3">
                <span className={`${k.text ? 'text-xl leading-tight' : 'text-[2rem] leading-none'} font-semibold tracking-tight tabular-nums ${toneText(k.tone)}`}>{k.value}</span>
                {k.sparkHtml && <span className="shrink-0 opacity-80" dangerouslySetInnerHTML={html(k.sparkHtml)} />}
            </div>
            <span className="text-xs text-slate-500 app-dark:text-slate-400">{k.sub}</span>
            {k.attentionHtml === undefined && <EvidenceLink ev={k.evidence} />}
            {k.attentionHtml !== undefined && (
                // Needs attention lives in the Negative share tile: the share, then the negative headlines to open. data-goto marks it as its
                // own thing, so opening a headline does not also open the tile's evidence.
                <div className="dash-attention mt-2 border-t border-slate-100 pt-2.5 app-dark:border-slate-800" data-goto="">
                    <div className="mb-1.5 text-xs font-semibold text-slate-700 app-dark:text-slate-300">Needs attention</div>
                    <div id="dash-live-alerts" className="live-alerts" hidden aria-live="polite" />
                    <ul className="dash-list m-0 flex max-h-40 list-none flex-col gap-2 overflow-y-auto p-0 pr-1 text-xs leading-snug" dangerouslySetInnerHTML={html(k.attentionHtml)} />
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
            className="kpi--alive group flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-slate-300 app-dark:border-slate-800 app-dark:bg-slate-900 app-dark:hover:border-slate-700">
            <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 app-dark:text-slate-400">Net sentiment, last 7 days</span>
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0 text-slate-400" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d={ICONS.pulse} /></svg>
            </div>
            <div className="flex items-end justify-between gap-3">
                <span className={`text-[2rem] leading-none font-semibold tracking-tight tabular-nums ${toneText(lead.tone)}`}>{lead.value}</span>
                {lead.sparkHtml && <span className="shrink-0 opacity-80" dangerouslySetInnerHTML={html(lead.sparkHtml)} />}
            </div>
            <span className="text-xs text-slate-500 app-dark:text-slate-400">{lead.sub}</span>
            {lead.tagged > 0 && (
                <>
                    <div className="mt-1 flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={lead.mix.map((m) => `${m.label} ${m.pct}%`).join(', ')}>
                        {lead.mix.filter((m) => m.n > 0).map((m) => <span key={m.key} className={SENT_BG[m.key]} style={{ width: `${m.pct}%` }} title={`${m.label}: ${m.n}`} />)}
                    </div>
                    {/* each part of the mix opens its own coverage, so "20% negative" is one click from the articles it counts */}
                    <ul className="m-0 flex list-none flex-wrap gap-x-3 gap-y-0.5 p-0 text-[11px] text-slate-600 app-dark:text-slate-300" data-goto="">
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

// The strap is dark whatever the week is doing, the way a broadcast ticker is; the colour that changes is the marker on the left,
// and how fast it beats. The word wears its colour with a ! because the app's older, unlayered stylesheet would otherwise win. Vermilion beating hard means something needs looking at, amber means there is not enough yet to judge, teal and
// slate are at rest — the slow beat only says the page is live. Nothing is said by colour alone: the word beside it carries the same thing.
const STATUS_STYLE: Record<string, { accent: string; word: string; pulse: string }> = {
    good: { accent: 'bg-teal-400', word: 'text-teal-300!', pulse: 'dash-pulse dash-pulse--calm' },
    stable: { accent: 'bg-slate-400', word: 'text-slate-300!', pulse: 'dash-pulse dash-pulse--calm' },
    collecting: { accent: 'bg-amber-400', word: 'text-amber-300!', pulse: 'dash-pulse dash-pulse--soon' },
    watch: { accent: 'bg-orange-500', word: 'text-orange-300!', pulse: 'dash-pulse dash-pulse--urgent' },
};

export interface TickerLine { text: string; source?: string; icon?: string }

// One line of the strap. The outlet is its own favicon, fetched from the outlet's domain and nowhere else; when it does not load the
// outlet's name takes its place, so the line never loses where it came from.
function TickerItem({ line }: { line: TickerLine }) {
    const [broken, setBroken] = useState(false);
    return (
        <span className="dash-ticker__item">
            {line.icon && !broken
                ? <img className="dash-ticker__logo" src={line.icon} alt={line.source || ''} title={line.source} width={16} height={16} onError={() => setBroken(true)} />
                : line.source ? <span className="dash-ticker__src">{line.source}</span> : null}
            <span>{line.text}</span>
        </span>
    );
}

const btn = 'inline-flex h-9 items-center gap-1.5 rounded-lg border px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500';
// The app's older stylesheet (unlayered) colours every button, and unlayered rules beat Tailwind's layered utilities, so the colours that
// must hold are marked important (the ! suffix).
const btnQuiet = `${btn} border-slate-200! bg-white! text-slate-700! hover:bg-slate-50! app-dark:border-slate-700! app-dark:bg-slate-900! app-dark:text-slate-200! app-dark:hover:bg-slate-800!`;
const btnMain = `${btn} border-slate-900! bg-slate-900! text-white! hover:bg-slate-700! app-dark:border-amber-400! app-dark:bg-amber-400! app-dark:text-slate-950! app-dark:hover:bg-amber-300!`;
const label = 'text-xs font-semibold text-slate-700 app-dark:text-slate-300';

export function BriefingDashboard(p: BriefingProps) {
    const st = STATUS_STYLE[p.status.k] || STATUS_STYLE.stable;
    return (
        <div id="dash-export-content" className="mx-auto flex w-full max-w-[1400px] flex-col gap-4 text-slate-900 app-dark:text-slate-100">
            {/* header */}
            <div className="flex flex-wrap items-end justify-between gap-3 pb-1">
                <div className="min-w-0">
                    <h2 className="m-0! text-2xl! font-semibold! tracking-tight">Executive Briefing</h2>
                    <p className="mt-1 mb-0 text-sm text-slate-500 app-dark:text-slate-400">{p.orgName ? `${p.orgName} · ` : ''}News coverage from the last 7 days{p.updatedAgo ? `, updated ${p.updatedAgo}` : ''}.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2" data-no-pdf>
                    <span dangerouslySetInnerHTML={html(p.autoToggleHtml)} />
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

            {/* status ticker */}
            {/* A newsroom strap: the state of the week on the left, its marker beating at the speed of how much attention it wants, and
                the day's lines sliding past on a dark band. The moving strip is decorative (aria-hidden) and the same words sit beside it
                as still text for screen readers; it pauses under the pointer or keyboard focus, and prefers-reduced-motion stops both the
                slide and the beat. Ten seconds a line, about fifty pixels a second, which is a reading pace rather than a news-channel one. */}
            <div title="A rule over the stored coverage, not an AI opinion. Tags are AI-made and can be wrong."
                className="dash-strap relative flex items-center gap-3 overflow-hidden rounded-xl border border-slate-800 bg-slate-900 py-2.5 pr-4 pl-5 text-slate-100 app-dark:border-slate-700 app-dark:bg-slate-950">
                <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1.5 ${st.accent}`} />
                <span className="flex shrink-0 items-center gap-2">
                    <span aria-hidden="true" className={`size-2 rounded-full ${st.accent} ${st.pulse}`} />
                    <span className={`text-[11px] font-bold tracking-wider uppercase ${st.word}`}>{p.status.label}</span>
                </span>
                <span aria-hidden="true" className="h-4 w-px shrink-0 bg-slate-100 opacity-25" />
                <div className="dash-ticker min-w-0 flex-1 text-sm text-slate-100" aria-hidden="true">
                    <div className="dash-ticker__track" style={{ '--ticker-dur': `${Math.max(40, p.ticker.length * 10)}s` } as CSSProperties}>
                        {[0, 1].map((copy) => p.ticker.map((line, i) => <TickerItem key={`${copy}-${i}`} line={line} />))}
                    </div>
                </div>
                <p role="status" className="sr-only">{p.status.label}. {p.heroLine}</p>
                <time className="hidden shrink-0 text-xs tabular-nums text-slate-400 sm:block">{p.stamp}</time>
            </div>

            {/* the four headline numbers */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <LeadTile lead={p.lead} onEvidence={p.onEvidence} />
                {p.kpis.map((k) => <KpiTile key={k.label} k={k} onEvidence={p.onEvidence} />)}
            </div>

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

            {/* where the coverage is: the full width under the numbers, the map with the chosen region's headlines beside it */}
            <Card className="overflow-hidden" bodyClass="p-0!" title="Where the coverage is"
                sub="Each circle is a region: bigger means more articles in the last 7 days; teal leans positive, vermilion leans negative." noPdf>
                <div className="mt-3 grid grid-cols-1 border-t border-slate-100 lg:grid-cols-[minmax(0,1fr)_22rem] app-dark:border-slate-800">
                    {/* Two panes, because the two halves of the country are 700 km apart and one map of both is mostly sea. A region's
                        numbers and headlines open in the map's own popup, so the card stays the map. */}
                    <div className="relative grid min-w-0 grid-cols-1 sm:grid-cols-[1fr_1.35fr]">
                        <div id="dash-region-map" className="h-[230px] w-full min-w-0 sm:h-[460px]" />
                        <div id="dash-region-map-east" className="h-[230px] w-full min-w-0 border-t border-white/40 sm:h-[460px] sm:border-t-0 sm:border-l" />
                        <span className="pointer-events-none absolute bottom-1 left-2 text-[10px] text-white/80 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">Peninsular Malaysia · Sabah, Sarawak &amp; Labuan — imagery: Esri</span>
                    </div>
                    {/* keywords of the day, beside the map */}
                    <aside className="flex min-w-0 flex-col border-t border-slate-100 px-5 py-4 lg:max-h-[460px] lg:border-t-0 lg:border-l app-dark:border-slate-800" aria-labelledby="dash-keywords-title">
                        <div className="flex items-center gap-2">
                            <h4 id="dash-keywords-title" className="m-0! text-sm! font-semibold! text-slate-900 app-dark:text-slate-100">Keywords of the day</h4>
                            <span dangerouslySetInnerHTML={html(p.verifiedBadgeHtml)} />
                        </div>
                        <p className="mt-0.5 mb-3 text-xs text-slate-500 app-dark:text-slate-400">The words and names in the last 24 hours of headlines. Bigger means more headlines; choose one to search the coverage.</p>
                        <div id="dash-topics-body" className="dash-topics__cloud min-h-0 flex-1 overflow-y-auto" aria-live="polite"><p className="m-0 text-sm text-slate-500">Reading today's headlines…</p></div>
                    </aside>
                </div>
            </Card>

            {/* first visit only: the remaining steps one at a time. The same steps stay on the page below for everyone else. */}
            <GetStarted steps={p.startSteps} onGo={p.onStartGo} onDone={() => { /* the card below carries on from here */ }} />
            {/* half the width: it is a short checklist, not a section of the briefing */}
            {/* half the width: it is a short checklist, not a section of the briefing. A one-column grid row, because the app's own
                stylesheet sets the width of a .card and would win against a width utility here. */}
            {p.startHtml && (
                <div className="grid grid-cols-1 lg:grid-cols-2">
                    <div className="min-w-0" dangerouslySetInnerHTML={html(p.startHtml)} />
                </div>
            )}

            {/* the trend, the full width, with unusual days flagged */}
            <Card title="Coverage and net sentiment by day" sub="Two charts on the same dates: how much was written, and how it leaned."
                aside={p.spike ? <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 app-dark:bg-amber-950 app-dark:text-amber-300" title="A day with at least twice the usual number of articles">Spike: {p.spike.label}</span> : undefined}>
                {p.spike && <p className="mt-0 mb-2 text-xs text-slate-600 app-dark:text-slate-300">{p.spike.label} had {p.spike.n} articles, {p.spike.ratio}× the usual day this week. Open the headlines from that day to see what drove it.</p>}
                <div className={label}>Articles per day</div>
                <div id="dash-trend-chart" className="-mx-1" />
                <div className={`${label} mt-2 border-t border-slate-100 pt-3 app-dark:border-slate-800`}>Net sentiment per day <span className="font-normal text-slate-500">(positive minus negative, −100 to +100)</span></div>
                <div id="dash-net-chart" className="-mx-1" />
            </Card>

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
                <Card className="md:col-span-2 xl:col-span-1" title="Most covered sectors" sub="Tagged articles this week, split by tone.">
                    <div id="dash-sector-chart" className="-mx-1" />
                    {p.otherCount > 0 && <p className="mt-1 mb-0 text-xs text-slate-500 app-dark:text-slate-400">Not shown: {p.otherCount} general-news article{p.otherCount === 1 ? '' : 's'} tagged “Other”.</p>}
                </Card>
            </div>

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
        </div>
    );
}
