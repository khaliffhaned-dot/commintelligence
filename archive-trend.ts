// The "All-time trend" card on the Client Coverage screen: mentions per year or month from the coverage archive (GET /api/archive),
// with share of voice when the client has competitors. Self-contained: index.tsx only places the slot and calls mountArchiveTrend().
// When the archive is switched off, the card says so plainly and makes no further requests.

declare let ApexCharts: any;

export type Granularity = 'year' | 'month';
export interface ArchivePoint { period: string; mentions: number; netSentiment: number | null; shareOfVoice: number | null; sentiment: { positive: number; neutral: number; negative: number } }
export interface ArchiveReply {
    enabled: boolean; note?: string; error?: string;
    granularity?: Granularity; from?: string; to?: string; competitors?: string[];
    series?: ArchivePoint[]; totals?: { mentions: number; positive: number; neutral: number; negative: number };
    topOutlets?: { source: string; mentions: number }[]; cached?: boolean;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026" stays "2026"; "2026-03" becomes "Mar 2026". */
export const periodLabel = (p: string) => { const m = /^(\d{4})-(\d{2})$/.exec(p); return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : p; };

/** The ApexCharts options for the trend: mentions always, share of voice (on a second axis) when there are competitors. */
export function trendChartOptions(r: ArchiveReply, theme: 'light' | 'dark', axisColor: string) {
    const s = r.series || [];
    const withVoice = (r.competitors || []).length > 0;
    const series: any[] = [{ name: 'Mentions', data: s.map((p) => p.mentions) }];
    if (withVoice) series.push({ name: 'Share of voice (%)', data: s.map((p) => p.shareOfVoice) });
    const axis = { labels: { style: { colors: axisColor } } };
    return {
        series,
        chart: { type: 'line', height: 260, toolbar: { show: false }, zoom: { enabled: false } },
        stroke: { width: 2, curve: 'straight' }, markers: { size: s.length > 24 ? 0 : 3 }, dataLabels: { enabled: false },
        xaxis: { categories: s.map((p) => periodLabel(p.period)), tickAmount: Math.min(s.length, 12), ...axis },
        yaxis: withVoice
            ? [{ ...axis, forceNiceScale: true, min: 0, labels: { ...axis.labels, formatter: (v: number) => String(Math.round(v)) } },
               { ...axis, opposite: true, min: 0, max: 100, labels: { ...axis.labels, formatter: (v: number) => v === null ? '' : `${Math.round(v)}%` } }]
            : { ...axis, forceNiceScale: true, min: 0, labels: { ...axis.labels, formatter: (v: number) => String(Math.round(v)) } },
        colors: withVoice ? ['var(--primary)', 'var(--success)'] : ['var(--primary)'],
        legend: { labels: { colors: axisColor } },
        tooltip: { theme },
        grid: { borderColor: 'var(--border-color)' },
    };
}

/** One sentence under the chart, from the totals. */
export function trendSummary(r: ArchiveReply): string {
    const t = r.totals;
    if (!t) return '';
    const tagged = t.positive + t.neutral + t.negative;
    const span = `${periodLabel(r.from || '')} to ${periodLabel(r.to || '')}`;
    if (!t.mentions) return `No mentions in the archive from ${span}.`;
    const mood = tagged ? ` ${Math.round((t.positive / tagged) * 100)}% positive, ${Math.round((t.negative / tagged) * 100)}% negative.` : '';
    return `${t.mentions.toLocaleString('en-GB')} mention${t.mentions === 1 ? '' : 's'} from ${span}.${mood}`;
}

/** The empty card, placed by index.tsx. */
export const archiveTrendSlot = () => `<div class="card" id="cc-archive-card" style="margin-bottom:1.5rem;">
    <div class="card-body pb-0" style="display:flex; gap:0.75rem; flex-wrap:wrap; align-items:center; justify-content:space-between;"><h3>All-time trend</h3>
        <div class="segment-tabs" role="group" aria-label="Show the trend by"><button type="button" class="segment-tab active" data-archive-gran="year" aria-pressed="true">By year</button><button type="button" class="segment-tab" data-archive-gran="month" aria-pressed="false">By month</button></div></div>
    <div class="card-body"><div id="cc-archive-out" aria-live="polite"><div class="spinner"></div></div></div></div>`;

let chart: any = null;
let seq = 0;

/**
 * Loads the trend into the slot and wires the year/month toggle. `fetchJson` is the app's signed-in fetch that returns parsed JSON.
 * A failure shows a short message in the card and never affects the rest of the screen.
 */
export function mountArchiveTrend(opts: { clientId: string; fetchJson: (url: string) => Promise<ArchiveReply>; escapeHtml: (s: string) => string }) {
    const card = document.getElementById('cc-archive-card');
    const out = document.getElementById('cc-archive-out');
    if (!card || !out) return;
    const esc = opts.escapeHtml;
    const load = async (gran: Granularity) => {
        const mine = ++seq;
        card.querySelectorAll<HTMLButtonElement>('[data-archive-gran]').forEach((b) => { const on = b.dataset.archiveGran === gran; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
        out.innerHTML = '<div class="spinner"></div>';
        let r: ArchiveReply;
        try { r = await opts.fetchJson(`/api/archive?clientId=${encodeURIComponent(opts.clientId)}&granularity=${gran}`); }
        catch { r = { enabled: true, error: 'The archive could not be read just now. Try again later.' }; }
        if (mine !== seq || !document.body.contains(out)) return;
        if (chart) { try { chart.destroy(); } catch { /* already gone */ } chart = null; }
        if (r && r.enabled === false) {
            out.innerHTML = `<p class="text-secondary" style="margin:0;">Archive not connected yet. When it is, this shows mentions, sentiment and share of voice for every year we have collected.</p>`;
            card.querySelector('.segment-tabs')?.setAttribute('hidden', '');
            return;
        }
        if (!r || r.error || !r.series) { out.innerHTML = `<p class="error-message">${esc((r && r.error) || 'The archive could not be read just now.')}</p>`; return; }
        const outlets = (r.topOutlets || []).slice(0, 5);
        out.innerHTML = `<div id="cc-archive-chart"></div><p class="text-secondary" style="margin-bottom:0;">${esc(trendSummary(r))}${outlets.length ? ` Top outlets: ${outlets.map((o) => `${esc(o.source)} (${o.mentions})`).join(', ')}.` : ''} <span style="display:block;font-size:0.8rem;">Counted from the all-time archive, a separate store from the period shown above, so the two totals can differ.</span></p>`;
        const theme = document.body.classList.contains('dark') ? 'dark' : 'light';
        const axisColor = getComputedStyle(document.body).getPropertyValue('--text-secondary').trim() || (theme === 'dark' ? '#b0b3b8' : '#565e65');
        const el = document.getElementById('cc-archive-chart');
        if (el && typeof ApexCharts !== 'undefined') { chart = new ApexCharts(el, trendChartOptions(r, theme, axisColor)); chart.render(); }
    };
    card.querySelectorAll<HTMLButtonElement>('[data-archive-gran]').forEach((b) => b.addEventListener('click', () => load(b.dataset.archiveGran === 'month' ? 'month' : 'year')));
    load('year');
}
