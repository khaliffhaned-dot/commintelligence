// Data reports as real documents: text, tables and vector charts drawn with jsPDF from the numbers behind a view.
// Nothing on screen is photographed. Text in Latin script is real PDF text (selectable, searchable); text in Chinese or Tamil,
// which the built-in PDF fonts cannot show, is drawn into a small image by the browser instead (see `scriptImage`).
// Three reports share one kit, so they read as one family: the Executive Briefing, Client Coverage and Claim Check.

import { LOGO_PNG, LOGO_RATIO } from './pdf-logo';
export interface BriefingDay { label: string; n: number; net: number | null }
export interface BriefingSector { name: string; pos: number; neu: number; neg: number; total: number }
export interface BriefingItem { title: string; url: string; source: string; publishedAt: number; sector?: string; sentiment?: string; extra?: string }
export interface Kpi { label: string; value: string; sub: string; tone?: 'good' | 'bad' | '' }
export interface Mix { Positive: number; Neutral: number; Negative: number }
export interface BriefingModel {
    org: string; client: string; reference: string; generated: string; periodLabel: string;
    status: { k: string; label: string }; heroLine: string; glance: string[];
    kpis: Kpi[]; mix: Mix;
    days: BriefingDay[]; sectors: BriefingSector[]; outlets: { name: string; n: number }[];
    watch: BriefingItem[]; latest: BriefingItem[]; aiSummary: string; notes: string[]; taggedShare: number | null;
}
export interface CoverageModel {
    org: string; client: string; reference: string; generated: string; periodLabel: string;
    status: { k: string; label: string }; heroLine: string; kpis: Kpi[];
    insights: { tone: string; text: string }[]; compareLabel: string;
    unit: 'day' | 'month'; days: BriefingDay[]; mix: Mix;
    voice: { name: string; n: number; share: number | null; isClient: boolean }[]; sources: { name: string; n: number }[];
    mentions: BriefingItem[]; totalMentions: number; terms: { term: string; mentions: number; note: string }[]; notes: string[];
    title?: string; aiSummary?: string; aiAction?: string; // a weekly or monthly report names itself and adds a written summary
}
export interface ClaimModel {
    org: string; client: string; reference: string; generated: string; claim: string; claimSha: string;
    verdict: string; confidence: string; reasoning: string; error: string; corpusArticles: number; corpusOldest: string;
    supporting: BriefingItem[]; contradicting: BriefingItem[]; related: BriefingItem[];
    risk: string; riskReason: string;
    spread: { matches: number; outlets: number; firstSeen: string; days: BriefingDay[]; sources: { name: string; n: number }[] };
}

type RGB = [number, number, number];
const C: Record<string, RGB> = {
    ink: [15, 23, 42], body: [51, 65, 85], muted: [100, 116, 139], line: [226, 232, 240], panel: [248, 250, 252],
    amber: [245, 158, 11], pos: [22, 163, 74], neu: [148, 163, 184], neg: [220, 38, 38], bar: [71, 85, 105],
};
const STATUS: Record<string, RGB> = { good: C.pos, stable: C.bar, watch: C.neg, collecting: C.muted, mixed: C.amber };
const PAGE_W = 595.28, PAGE_H = 841.89, M = 44, CONTENT_W = PAGE_W - 2 * M, TOP = 64, BOTTOM = PAGE_H - 48;

/** Round chart maxima up to a readable whole-number step: 1, 2, 5, 10, 20, 50... */
export function niceMax(v: number): { max: number; step: number } {
    if (!(v > 0)) return { max: 4, step: 1 };
    const raw = v / 4, pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = Math.max(1, [1, 2, 5, 10].map((f) => f * pow).find((s) => s >= raw) || 10 * pow);
    return { max: Math.ceil(v / step) * step, step };
}
/** Whole-number percentages that always add up to 100 (largest remainder). */
export function percentParts(values: number[]): number[] {
    const total = values.reduce((a, b) => a + b, 0);
    if (!total) return values.map(() => 0);
    const exact = values.map((v) => (v / total) * 100), floor = exact.map(Math.floor);
    let left = 100 - floor.reduce((a, b) => a + b, 0);
    exact.map((e, i) => [e - floor[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { floor[i]++; left--; } });
    return floor;
}
/** True when the built-in PDF fonts (Latin-1 plus common punctuation) can show the text as it is. */
export const latinOnly = (s: string) => /^[\u0000-ÿ–—‘’“”•…€]*$/.test(s);
/** AI text often arrives HTML-escaped for the screen (&#39; &quot; &amp;); a PDF needs the characters themselves. */
export const decodeEntities = (s: string) => String(s ?? '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

/** The shared page machinery: a cursor `y`, wrapping text, headings, cover, tiles, lists, charts and the running header/footer. */
class Kit {
    doc: any; y = TOP;
    constructor(jsPDF: any) { this.doc = new jsPDF({ orientation: 'p', unit: 'pt', format: 'a4', compress: true }); }
    color(c: RGB, kind: 'text' | 'fill' | 'draw' = 'text') { const d = this.doc; if (kind === 'text') d.setTextColor(...c); else if (kind === 'fill') d.setFillColor(...c); else d.setDrawColor(...c); }
    font(size: number, style: 'normal' | 'bold' = 'normal', c: RGB = C.body) { this.doc.setFont('helvetica', style); this.doc.setFontSize(size); this.color(c); }
    newPage() { this.doc.addPage(); this.y = TOP; }
    need(h: number) { if (this.y + h > BOTTOM) this.newPage(); }

    /**
     * Text that wraps to `w` at the cursor; Chinese/Tamil text becomes a crisp image. HTML entities from AI text (&#39; &amp;...) are decoded.
     * A paragraph that reaches the bottom margin continues on a new page. Returns the height to add to the cursor: callers do
     * `y += para(...)`, which leaves the cursor below the last line even after a page break (the cursor itself is not moved here).
     */
    para(s: string, x: number, w: number, size: number, style: 'normal' | 'bold' = 'normal', c: RGB = C.body, lh = 1.4, link?: string): number {
        s = decodeEntities(s);
        if (!latinOnly(s)) return scriptImage(this.doc, s, x, this.y, w, size, c, style === 'bold', link);
        this.font(size, style, c);
        const lines: string[] = this.doc.splitTextToSize(s, w), step = size * lh;
        let cy = this.y;
        for (const ln of lines) {
            if (cy + step > BOTTOM) { this.newPage(); this.font(size, style, c); cy = this.y; }
            this.doc.text(ln, x, cy + size);
            if (link) this.doc.link(x, cy, Math.min(w, this.doc.getTextWidth(ln)), size * 1.2, { url: link });
            cy += step;
        }
        return cy - this.y;
    }
    heading(s: string, sub?: string) {
        this.need(60); this.font(15, 'bold', C.ink); this.doc.text(s, M, this.y + 15); this.y += 22;
        if (sub) { this.y += this.para(sub, M, CONTENT_W, 9, 'normal', C.muted, 1.3) + 2; }
        this.color(C.line, 'draw'); this.doc.setLineWidth(0.6); this.doc.line(M, this.y, M + CONTENT_W, this.y); this.y += 12;
    }
    sub(s: string) { this.need(40); this.font(11, 'bold', C.ink); this.doc.text(s, M, this.y + 11); this.y += 20; }

    cover(title: string, subtitle: string, meta: [string, string][]) {
        const d = this.doc;
        this.color(C.amber, 'fill'); d.rect(M, 40, 56, 4, 'F');
        d.addImage(LOGO_PNG, 'PNG', M, 47, 40, 40 * LOGO_RATIO); this.font(11, 'bold', C.ink); d.text('PRVAIL', M + 46, 71);
        this.font(9, 'normal', C.muted); d.text('Communications intelligence report', M, 96);
        this.font(30, 'bold', C.ink); d.text(title, M, 126);
        this.y = 134; this.y += this.para(subtitle, M, CONTENT_W, 12, 'normal', C.body, 1.3) + 10;
        const rows = meta.filter(([, v]) => v);
        this.color(C.panel, 'fill'); d.roundedRect(M, this.y, CONTENT_W, rows.length * 18 + 16, 6, 6, 'F');
        const y0 = this.y;
        rows.forEach(([k, v], i) => {
            this.font(9, 'normal', C.muted); d.text(k, M + 14, y0 + 22 + i * 18);
            if (latinOnly(v)) { this.font(9.5, 'normal', C.ink); d.text(d.splitTextToSize(v, CONTENT_W - 130)[0], M + 110, y0 + 22 + i * 18); }
            else { this.y = y0 + 12 + i * 18; this.para(v, M + 110, CONTENT_W - 130, 9.5, 'normal', C.ink); }
        });
        this.y = y0 + rows.length * 18 + 32;
    }
    /** A panel with a coloured left edge: a small capitalised label and a short paragraph. */
    statusBox(label: string, c: RGB, text: string) {
        const d = this.doc;
        this.font(10.5, 'normal', C.body); const lines: string[] = text ? d.splitTextToSize(decodeEntities(text), CONTENT_W - 32) : [];
        const h = 32 + lines.length * 15 + (lines.length ? 14 : 0);
        this.need(h + 10);
        this.color(C.panel, 'fill'); d.roundedRect(M, this.y, CONTENT_W, h, 6, 6, 'F');
        this.color(c, 'fill'); d.rect(M, this.y, 4, h, 'F');
        this.font(9, 'bold', c); d.text(label.toUpperCase(), M + 16, this.y + 20);
        this.font(10.5, 'normal', C.ink); lines.forEach((l, i) => d.text(l, M + 16, this.y + 38 + i * 15));
        this.y += h + 22;
    }
    kpis(list: Kpi[]) {
        if (!list.length) return;
        const d = this.doc, gap = 10, tw = (CONTENT_W - gap * (list.length - 1)) / list.length, th = 78;
        this.need(th + 20);
        list.forEach((k, i) => {
            const x = M + i * (tw + gap);
            this.color(C.line, 'draw'); d.setLineWidth(0.8); d.roundedRect(x, this.y, tw, th, 6, 6, 'S');
            this.font(8, 'normal', C.muted); d.text(d.splitTextToSize(k.label, tw - 20)[0], x + 10, this.y + 16);
            const value = latinOnly(k.value) ? k.value : '—';
            this.font(value.length > 12 ? 12 : value.length > 8 ? 15 : 20, 'bold', k.tone === 'good' ? C.pos : k.tone === 'bad' ? C.neg : C.ink); d.text(d.splitTextToSize(value, tw - 20)[0], x + 10, this.y + 42);
            this.font(7.5, 'normal', C.muted); d.splitTextToSize(latinOnly(k.sub) ? k.sub : '', tw - 20).slice(0, 2).forEach((l: string, j: number) => d.text(l, x + 10, this.y + 56 + j * 9));
        });
        this.y += th + 26;
    }
    bullets(lines: { text: string; tag?: string; tone?: RGB }[]) {
        lines.forEach((g) => {
            this.need(30);
            let x = M + 14;
            if (g.tag) { this.font(8, 'bold', g.tone || C.muted); this.doc.text(g.tag.toUpperCase(), M, this.y + 10.5); x = M + 52; }
            else { this.font(10.5, 'normal', C.ink); this.doc.text('•', M + 2, this.y + 10.5); }
            this.y += this.para(g.text, x, CONTENT_W - (x - M), 10.5, 'normal', C.ink) + 4;
        });
    }
    /** One horizontal bar per check. Bar length and colour both follow the level (0 to 3), so the picture reads without the words. */
    levelBars(title: string, rows: { name: string; level: number; label: string; color: RGB }[]) {
        const d = this.doc, rh = 24, labelW = 190, valW = 54, barX = M + labelW, barW = CONTENT_W - labelW - valW - 8;
        this.need(34 + Math.min(rows.length, 4) * rh); this.sub(title);
        rows.forEach((r) => {
            this.need(rh + 4);
            this.font(9.5, 'normal', C.ink); d.text(d.splitTextToSize(decodeEntities(r.name), labelW - 10)[0], M, this.y + 12);
            this.color(C.panel, 'fill'); d.roundedRect(barX, this.y + 3, barW, 11, 3, 3, 'F');
            if (r.level > 0) { this.color(r.color, 'fill'); d.roundedRect(barX, this.y + 3, barW * Math.min(1, r.level / 3), 11, 3, 3, 'F'); }
            this.font(8.5, 'bold', r.color); d.text(r.label.toUpperCase(), barX + barW + 8, this.y + 12);
            this.y += rh;
        });
        this.y += 12;
    }
    mixBar(mix: Mix, title = 'Sentiment mix') {
        const d = this.doc;
        this.need(90); this.font(11, 'bold', C.ink); d.text(title, M, this.y + 11); this.y += 22;
        const vals = [mix.Positive, mix.Neutral, mix.Negative], pct = percentParts(vals), total = vals.reduce((a, b) => a + b, 0);
        if (!total) { this.font(9.5, 'normal', C.muted); d.text('No tagged articles in this period yet.', M, this.y + 8); this.y += 22; return; }
        let x = M; const cols = [C.pos, C.neu, C.neg];
        vals.forEach((v, i) => { const w = (v / total) * CONTENT_W; if (w > 0) { this.color(cols[i], 'fill'); d.rect(x, this.y, w, 18, 'F'); } x += w; });
        this.y += 30;
        ['Positive', 'Neutral', 'Negative'].forEach((lbl, i) => { const lx = M + i * 150; this.color(cols[i], 'fill'); d.rect(lx, this.y - 7, 8, 8, 'F'); this.font(9.5, 'normal', C.ink); d.text(`${lbl} ${pct[i]}%  (${vals[i]})`, lx + 13, this.y); });
        this.y += 22;
    }
    items(items: BriefingItem[], start = 1) {
        items.forEach((it, i) => {
            this.need(44);
            this.font(9, 'bold', C.muted); this.doc.text(String(start + i), M, this.y + 10);
            this.y += this.para(it.title, M + 18, CONTENT_W - 18, 10.5, 'bold', C.ink, 1.3, /^https?:\/\//i.test(it.url) ? it.url : undefined);
            const meta = [it.source, it.publishedAt ? ago(it.publishedAt) : '', it.sector, it.sentiment, it.extra].filter(Boolean).join('  ·  ');
            this.y += this.para(meta, M + 18, CONTENT_W - 18, 8.5, 'normal', it.sentiment === 'Negative' ? C.neg : C.muted, 1.3) + 8;
        });
    }
    itemList(title: string, sub: string, items: BriefingItem[], empty: string) {
        this.heading(title, sub);
        if (!items.length) { this.font(10, 'normal', C.muted); this.doc.text(empty, M, this.y + 10); this.y += 24; return; }
        this.items(items); this.y += 6;
    }
    daily(days: BriefingDay[], o: { title: string; series: string; net?: boolean }) { this.need(220); this.y += chartDaily(this.doc, M, this.y, CONTENT_W, 200, days, o) + 18; }
    bars(title: string, rows: { name: string; n: number; label?: string; highlight?: boolean }[], empty: string) {
        this.need(40 + Math.min(rows.length, 8) * 22); this.sub(title);
        this.y += chartBars(this.doc, M, this.y, CONTENT_W, rows, empty) + 14;
    }
    /** A plain table: header row, hairlines, wrapped cells. Widths are fractions of the content width. */
    table(head: string[], rows: string[][], widths: number[]) {
        const d = this.doc, xs = widths.reduce<number[]>((a, w, i) => [...a, (a[i] ?? M) + w * CONTENT_W], [M]);
        const header = () => { this.font(8.5, 'bold', C.muted); head.forEach((h, i) => d.text(h, xs[i] + 4, this.y + 10)); this.y += 16; this.color(C.line, 'draw'); d.setLineWidth(0.6); d.line(M, this.y, M + CONTENT_W, this.y); this.y += 4; };
        this.need(40); header();
        rows.forEach((r) => {
            this.font(9, 'normal', C.ink);
            const cells = r.map((c, i) => (latinOnly(c) ? d.splitTextToSize(c, widths[i] * CONTENT_W - 8) : [c]) as string[]);
            const h = Math.max(...cells.map((c) => c.length)) * 12 + 8;
            if (this.y + h > BOTTOM) { this.newPage(); header(); }
            cells.forEach((c, i) => { if (latinOnly(r[i])) { this.font(9, i === 0 ? 'bold' : 'normal', i === 0 ? C.ink : C.body); c.forEach((l, j) => d.text(l, xs[i] + 4, this.y + 11 + j * 12)); } else { const y0 = this.y; this.y += 2; this.para(r[i], xs[i] + 4, widths[i] * CONTENT_W - 8, 9, 'normal', C.ink); this.y = y0; } });
            this.y += h; this.color(C.line, 'draw'); d.setLineWidth(0.4); d.line(M, this.y - 2, M + CONTENT_W, this.y - 2);
        });
        this.y += 10;
    }
    about(sections: [string, string][]) {
        this.newPage(); this.heading('About this report');
        sections.forEach(([h, t]) => { this.need(70); this.font(10.5, 'bold', C.ink); this.doc.text(h, M, this.y + 11); this.y += 17; this.y += this.para(t, M, CONTENT_W, 10, 'normal', C.body) + 12; });
    }
    /** Running header (pages 2+) and footer (every page) with the reference and "Page X of N". */
    finish(title: string, client: string, reference: string, org: string) {
        const d = this.doc, pages = d.internal.getNumberOfPages();
        for (let p = 1; p <= pages; p++) {
            d.setPage(p);
            if (p > 1) { d.addImage(LOGO_PNG, 'PNG', M, 24, 20, 20 * LOGO_RATIO); this.font(8, 'bold', C.amber); d.text('PRVAIL', M + 25, 34); this.font(8, 'normal', C.muted); d.text(`${title}${client && latinOnly(client) ? '  ·  ' + client : ''}`, PAGE_W - M, 34, { align: 'right' }); this.color(C.line, 'draw'); d.setLineWidth(0.5); d.line(M, 42, PAGE_W - M, 42); }
            this.color(C.line, 'draw'); d.setLineWidth(0.5); d.line(M, PAGE_H - 36, PAGE_W - M, PAGE_H - 36);
            this.font(7.5, 'normal', C.muted); d.text(`Ref ${reference}`, M, PAGE_H - 24); d.text(`Confidential${org && latinOnly(org) ? '  ·  ' + org : ''}`, PAGE_W / 2, PAGE_H - 24, { align: 'center' }); d.text(`Page ${p} of ${pages}`, PAGE_W - M, PAGE_H - 24, { align: 'right' });
        }
        return d;
    }
}

const METHOD = 'Measures follow the AMEC Barcelona Principles 4.0: outputs, outcomes and impact are reported separately, and no advertising value equivalents are used. Net sentiment is positive minus negative as a share of tagged articles, from -100 to +100. Small samples swing widely.';

// ==================================================================== Executive Briefing
export function buildBriefingPdf(jsPDF: any, m: BriefingModel): any {
    const k = new Kit(jsPDF);
    k.cover('Executive Briefing', `Malaysia media coverage, ${m.periodLabel}`, [['Organisation', m.org], ['Client', m.client || 'All coverage'], ['Period', m.periodLabel], ['Generated', m.generated], ['Reference', m.reference]]);
    k.statusBox(m.status.label, STATUS[m.status.k] || C.bar, m.heroLine);
    k.kpis(m.kpis);
    if (m.glance.length) { k.heading('In brief', 'Written from the numbers in this report by fixed rules. No AI model is involved.'); k.bullets(m.glance.map((text) => ({ text }))); }
    if (m.aiSummary) {
        k.y += 8;
        k.heading('This week at a glance (AI estimate)', 'Written by an AI model from the stored headlines. It can be wrong: check the headlines in this report.');
        k.y += k.para(m.aiSummary, M, CONTENT_W, 10.5, 'normal', C.ink) + 10;
    }

    k.newPage();
    k.heading('Coverage and sentiment', `Tagged news articles, ${m.periodLabel}. Sentiment is an AI estimate from headlines.`);
    k.daily(m.days, { title: 'Articles and net sentiment by day', series: 'Articles', net: true });
    k.mixBar(m.mix);
    k.need(60 + m.sectors.length * 22); k.sub('Most covered sectors');
    k.y += chartSectors(k.doc, M, k.y, CONTENT_W, m.sectors) + 10;

    k.newPage();
    k.heading('Who is covering it', `Articles per outlet, ${m.periodLabel}.`);
    k.y += chartBars(k.doc, M, k.y, CONTENT_W, m.outlets, 'No outlet data in this period yet.') + 16;
    k.itemList('Needs attention', 'Recent headlines tagged Negative. Open each one before acting: tags are AI estimates.', m.watch, 'No recent headline is tagged Negative.');
    k.itemList('Latest headlines', 'The newest stored coverage. Titles link to the original article.', m.latest, 'No headlines stored yet.');

    k.about([
        ['Where the data comes from', 'Coverage is collected from Malaysian news outlets and stored with a link to the original article. Counts, shares and trends are calculated from that stored coverage for the period shown.'],
        ['How tags are assigned', `Sector, sentiment and audience labels are assigned automatically by AI from headlines${m.taggedShare === null ? '' : ` (${m.taggedShare}% of articles in the period are tagged)`}. They can be wrong. Where your team has reviewed a tag, the correction is used in your own figures.`],
        ['How to read the measures', METHOD],
        ['Limits to keep in mind', 'Coverage is mainly news. It is not public opinion and not polling. An AI opinion is not proof.'],
        ...m.notes.map((n): [string, string] => ['Note', n]),
        ['This report', `Reference ${m.reference}. Generated ${m.generated}${m.org ? ` for ${m.org}` : ''}. Confidential: prepared for the organisation named above.`],
    ]);
    return k.finish('Executive Briefing', m.client, m.reference, m.org);
}

// ==================================================================== Client Coverage
export function buildCoveragePdf(jsPDF: any, m: CoverageModel): any {
    const k = new Kit(jsPDF);
    k.cover(m.title || 'Client Coverage', `${m.client}, ${m.periodLabel}`, [['Organisation', m.org], ['Client', m.client], ['Period', m.periodLabel], ['Generated', m.generated], ['Reference', m.reference]]);
    k.statusBox(m.status.label, STATUS[m.status.k] || C.bar, m.heroLine);
    k.kpis(m.kpis);
    if (m.aiSummary) {
        k.heading('Summary of the period (AI estimate)', 'Written by an AI model from the stored headlines. It can be wrong: check the mentions in this report.');
        k.y += k.para(m.aiSummary, M, CONTENT_W, 10.5, 'normal', C.ink) + 6;
        if (m.aiAction) k.y += k.para('Suggested next step: ' + m.aiAction, M, CONTENT_W, 10, 'bold', C.body) + 8;
    }
    if (m.insights.length) {
        k.heading('What changed', `${m.compareLabel}. Worked out from the numbers in this report by fixed rules, with no AI.`);
        k.bullets(m.insights.map((i) => ({ text: i.text, tag: i.tone === 'bad' ? 'Watch' : i.tone === 'good' ? 'Good' : 'Note', tone: i.tone === 'bad' ? C.neg : i.tone === 'good' ? C.pos : C.muted })));
    }

    k.newPage();
    k.heading('Coverage and sentiment', `Mentions of ${latinOnly(m.client) ? m.client : 'the client'} in stored news and social posts, ${m.periodLabel}. Sentiment is an AI estimate unless your team checked it.`);
    k.daily(m.days, { title: `Mentions per ${m.unit}`, series: 'Mentions' });
    k.mixBar(m.mix);
    if (m.voice.length > 1) k.bars('Share of voice against named competitors', m.voice.map((v) => ({ name: v.name, n: v.n, label: `${v.n}${v.share === null ? '' : `  (${v.share}%)`}`, highlight: v.isClient })), 'No competitor data.');
    k.bars('Top sources', m.sources.slice(0, 8), 'No source data in this period yet.');

    k.newPage();
    k.heading('Mentions, newest first', `Showing ${m.mentions.length} of ${m.totalMentions}. Titles link to the original article or post.`);
    if (!m.mentions.length) { k.font(10, 'normal', C.muted); k.doc.text('No mentions in this period.', M, k.y + 10); k.y += 24; } else k.items(m.mentions);
    if (m.terms.length) {
        k.y += 6; k.heading('Search terms', 'The watchlist names matched against headlines and social posts, as whole words.');
        k.table(['Term', 'Matches', 'Notes'], m.terms.map((t) => [t.term, t.mentions ? String(t.mentions) : 'No matches', t.note]), [0.32, 0.14, 0.54]);
    }

    k.about([
        ['Where the data comes from', 'Mentions are found by matching the client\'s watchlist (names, aliases and exclusions) against the headlines and social posts the platform has stored. Article body text is not read, so a name that appears only inside an article is missed.'],
        ['How tags are assigned', 'Sentiment is assigned automatically by AI from the headline, unless your team has checked and corrected it. Share of voice counts mentions of the client against the competitors named in the watchlist.'],
        ['How to read the measures', METHOD],
        ['Limits to keep in mind', 'Coverage is mainly news. It is not public opinion and not polling. A name shared with something else can be mixed up with it: check the search terms above.'],
        ...m.notes.map((n): [string, string] => ['Note', n]),
        ['This report', `Reference ${m.reference}. Generated ${m.generated}${m.org ? ` for ${m.org}` : ''}. Confidential: prepared for the organisation named above.`],
    ]);
    return k.finish(m.title || 'Client Coverage', m.client, m.reference, m.org);
}

// ==================================================================== Claim Check
const VERDICT: Record<string, RGB> = { Supported: C.pos, Contradicted: C.neg, Mixed: C.amber, Unverified: C.muted };
export function buildClaimPdf(jsPDF: any, m: ClaimModel): any {
    const k = new Kit(jsPDF);
    k.cover('Claim Check', 'Checking a claim against stored Malaysian news coverage', [['Organisation', m.org], ['Client', m.client], ['Checked', m.generated], ['Reference', m.reference], ['Claim SHA-256', m.claimSha ? `${m.claimSha.slice(0, 16)}…${m.claimSha.slice(-8)}` : '']]);

    // The claim, quoted, with an amber rule down its left side.
    k.font(9, 'bold', C.muted); k.doc.text('THE CLAIM', M, k.y + 9); k.y += 16;
    const qy = k.y; k.y += 4; const qh = k.para(`“${m.claim}”`, M + 14, CONTENT_W - 14, 12.5, 'normal', C.ink, 1.35);
    k.color(C.amber, 'fill'); k.doc.rect(M, qy, 3, qh + 8, 'F'); k.y = qy + qh + 26;

    const v = m.verdict || 'No verdict';
    k.statusBox(`Verdict: ${v}${m.confidence ? `  ·  Confidence: ${m.confidence}` : ''}`, VERDICT[m.verdict] || C.muted, m.reasoning ? `${m.reasoning} (AI estimate)` : m.error || 'No assessment was produced.');
    k.kpis([
        { label: 'Verdict', value: v, sub: 'from the evidence cited below', tone: m.verdict === 'Supported' ? 'good' : m.verdict === 'Contradicted' ? 'bad' : '' },
        { label: 'Confidence', value: m.confidence || '—', sub: 'how firmly the evidence points one way' },
        { label: 'Related coverage', value: String(m.spread.matches), sub: `${m.spread.outlets} outlet${m.spread.outlets === 1 ? '' : 's'}, first seen ${m.spread.firstSeen}` },
        { label: 'Harm if false and shared', value: m.risk || '—', sub: 'an AI estimate', tone: /high/i.test(m.risk) ? 'bad' : '' },
    ]);
    k.y += k.para(`Based on ${m.corpusArticles} stored headlines going back to ${m.corpusOldest}, not the open web. “Unverified” means no evidence was found either way, not that the claim is false.`, M, CONTENT_W, 9.5, 'normal', C.muted, 1.35) + 8;

    k.newPage();
    const cited = m.supporting.length + m.contradicting.length;
    k.itemList('Supports the claim', 'Stored headlines the assessment cites as evidence for the claim.', m.supporting, 'No stored headline supports the claim.');
    k.itemList('Contradicts the claim', 'Stored headlines the assessment cites as evidence against it.', m.contradicting, 'No stored headline contradicts the claim.');
    if (m.related.length) k.itemList(cited ? 'Other related coverage' : 'Related coverage', 'Similar headlines that were not cited either way. Similarity is how closely the headline matches the claim.', m.related, '');

    if (m.spread.matches) {
        k.newPage();
        k.heading('Spread in stored coverage', `How often related headlines appeared, first seen ${m.spread.firstSeen}.`);
        k.daily(m.spread.days, { title: 'Related articles by day', series: 'Related articles' });
        k.bars('Outlets carrying it', m.spread.sources.slice(0, 8), 'No outlets.');
        if (m.riskReason) { k.sub(`Harm if false and shared: ${m.risk || 'not rated'}`); k.y += k.para(`${m.riskReason} (AI estimate)`, M, CONTENT_W, 10, 'normal', C.body) + 10; }
    }

    k.about([
        ['How the check works', 'The claim is compared with the headlines the platform has stored from Malaysian news outlets. The closest matches are found by meaning, not only by shared words, and an AI model reads them and says whether they support or contradict the claim, citing each one.'],
        ['How to read the verdict', 'Supported or Contradicted means the cited headlines point that way. Mixed means they disagree. Unverified means there is no evidence either way in stored coverage, which is not the same as false. A verdict is only as strong as the evidence cited.'],
        ['Limits to keep in mind', 'Only headlines are read, not full articles, and not the open web or social media. The assessment and the harm rating are AI estimates: confirm with the original sources before publishing or responding.'],
        ['The claim as checked', m.claimSha ? `The SHA-256 fingerprint of the claim text exactly as checked is ${m.claimSha}. Anyone holding the same text can recompute it to show the claim was not changed after the check.` : 'The claim is quoted on the first page exactly as it was checked.'],
        ['This report', `Reference ${m.reference}. Checked ${m.generated}${m.org ? ` for ${m.org}` : ''}. Confidential: prepared for the organisation named above.`],
    ]);
    return k.finish('Claim Check', m.client, m.reference, m.org);
}

// ---------------------------------------------------------------- Research report (the research agent)
export interface ResearchModel {
    org: string; client: string; reference: string; generated: string; question: string;
    report: { headline: string; summary: string; confidence: string; limitations: string; unsupportedDropped?: number;
        findings: { point: string; evidence: number[]; confidence: string; outlets?: number }[]; timeline: { date: string; event: string; evidence: number[] }[];
        voices: string[]; gaps: string[]; nextSteps: string[] };
    sources: { n: number; title: string; source: string; publishedAt: number; url?: string; sentiment?: string; kind?: string; via?: string }[];
    considered: number; trail: { round: number; query: string; archive: number; live: number }[];
    coverage: { queries: number; rounds: number; archive: number; live: number; days: number; from: string; to: string };
}
const CONF_COLOR: Record<string, RGB> = { High: C.pos, Medium: C.amber, Low: C.neg };

export function buildResearchPdf(jsPDF: any, m: ResearchModel): any {
    const k = new Kit(jsPDF), r = m.report, cov = m.coverage;
    const day = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
    k.cover('Research Report', 'A sourced answer from stored coverage and open news', [['Organisation', m.org], ['Client', m.client], ['Prepared', m.generated], ['Reference', m.reference], ['Period searched', `${cov.from} to ${cov.to}`]]);
    k.font(9, 'bold', C.muted); k.doc.text('THE QUESTION', M, k.y + 9); k.y += 16;
    const qy = k.y; k.y += 4; const qh = k.para(`“${decodeEntities(m.question)}”`, M + 14, CONTENT_W - 14, 12.5, 'normal', C.ink, 1.35);
    k.color(C.amber, 'fill'); k.doc.rect(M, qy, 3, qh + 8, 'F'); k.y = qy + qh + 26;
    k.statusBox(`Confidence: ${r.confidence}`, CONF_COLOR[r.confidence] || C.muted, `${decodeEntities(r.headline)} (AI estimate, check the sources)`);
    k.kpis([
        { label: 'Sources cited', value: String(m.sources.length), sub: `of ${m.considered} found` },
        { label: 'Searches run', value: String(cov.queries), sub: `${cov.rounds} round${cov.rounds === 1 ? '' : 's'}, the second fills gaps` },
        { label: 'From stored archive', value: String(cov.archive), sub: 'headlines and posts' },
        { label: 'From open news', value: String(cov.live), sub: 'GDELT, last 90 days at most' },
    ]);
    k.heading('Summary'); k.y += k.para(decodeEntities(r.summary), M, CONTENT_W, 10.5, 'normal', C.ink) + 12;
    if (r.findings.length) {
        k.heading('Key findings', 'Each finding names the sources behind it. Confidence rises with the number of different outlets.');
        k.bullets(r.findings.map((f) => ({ text: `${decodeEntities(f.point)} Sources ${f.evidence.join(', ')}${f.outlets ? ` (${f.outlets} outlet${f.outlets === 1 ? '' : 's'})` : ''}.`, tag: f.confidence, tone: CONF_COLOR[f.confidence] || C.bar })));
    }
    if (r.timeline.length) { k.heading('Timeline'); k.table(['Date', 'What happened', 'Sources'], r.timeline.map((t) => [t.date, decodeEntities(t.event), t.evidence.join(', ')]), [0.14, 0.72, 0.14]); }
    if (r.voices.length) { k.heading('Who is saying what'); k.bullets(r.voices.map((v) => ({ text: decodeEntities(v) }))); }
    if (r.gaps.length) { k.heading('What the sources do not tell us'); k.bullets(r.gaps.map((v) => ({ text: decodeEntities(v) }))); }
    if (r.nextSteps.length) { k.heading('Next steps', 'Most important first.'); k.bullets(r.nextSteps.map((v, i) => ({ text: decodeEntities(v), tag: `STEP ${i + 1}` }))); }
    k.newPage();
    k.heading('Sources', `The ${m.sources.length} sources the report cites. Open each one before relying on it.`);
    k.table(['No.', 'Headline', 'Outlet', 'Date'], m.sources.map((s) => [String(s.n), decodeEntities(s.title), decodeEntities(s.source || ''), day(s.publishedAt)]), [0.07, 0.58, 0.22, 0.13]);
    k.heading('How it was researched', 'Every search the agent ran, so the work can be repeated.');
    k.table(['Round', 'Search', 'Stored', 'Open news'], m.trail.map((t) => [String(t.round), decodeEntities(t.query), String(t.archive), String(t.live)]), [0.1, 0.6, 0.14, 0.16]);
    k.about([
        ['What was read', 'Headlines, outlets, dates and AI-tagged sentiment from the stored archive and from GDELT, and the text of stored social posts. Full articles were not read, so a headline can understate or overstate a story.'],
        ['How the report is checked', `Every finding and timeline entry must cite a numbered source. A citation to a source that does not exist is removed, and a finding with no valid source is dropped${r.unsupportedDropped ? ` (${r.unsupportedDropped} dropped here)` : ''}.`],
        ['Limits to keep in mind', decodeEntities(r.limitations) || 'The summary and the confidence levels are AI estimates. Confirm with the original sources before publishing or responding.'],
        ['This report', `Reference ${m.reference}. Prepared ${m.generated}${m.org ? ` for ${m.org}` : ''}. Confidential: prepared for the organisation named above.`],
    ]);
    return k.finish('Research Report', m.client, m.reference, m.org);
}

// ---------------------------------------------------------------- Campaign performance
export interface CampaignModel {
    org: string; client: string; reference: string; generated: string; campaign: string; status: string;
    from: string; to: string; previous: { from: string; to: string };
    mentions: number; before: number; delta: { mentions: number | null; net: number | null };
    sentiment: { Positive: number; Neutral: number; Negative: number; Untagged?: number }; netSentiment: number | null; beforeNet: number | null;
    byDay: { day: string; n: number }[]; topSources: { source: string; n: number }[]; shareOfVoice: { name: string; mentions: number; share: number | null; isClient?: boolean }[];
    latest: { title: string; source: string; publishedAt: number; sentiment: string | null }[]; truncated?: boolean;
    plan: { total: number; byStatus: Record<string, number>; byChannel: Record<string, number> };
}
export function buildCampaignPdf(jsPDF: any, m: CampaignModel): any {
    const k = new Kit(jsPDF), sign = (n: number | null, unit = '%') => (n === null ? 'n/a' : `${n > 0 ? '+' : ''}${n}${unit}`);
    const day = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
    k.cover('Campaign Performance', `${decodeEntities(m.campaign)} for ${decodeEntities(m.client)}`, [['Organisation', m.org], ['Client', m.client], ['Prepared', m.generated], ['Reference', m.reference], ['Campaign period', `${m.from} to ${m.to}`], ['Compared with', `${m.previous.from} to ${m.previous.to}`]]);
    const up = (m.delta.mentions ?? 0) >= 0;
    k.statusBox(`Coverage ${m.delta.mentions === null ? 'has no earlier period to compare' : up ? 'rose' : 'fell'}`, m.delta.mentions === null ? C.muted : up ? C.pos : C.neg,
        `${m.mentions} mentions in the campaign period against ${m.before} in the equal period before it (${sign(m.delta.mentions)}). This is earned coverage in the stored archive, not platform analytics such as reach or clicks.`);
    k.kpis([
        { label: 'Mentions', value: String(m.mentions), sub: `${m.before} before` },
        { label: 'Change', value: sign(m.delta.mentions), sub: 'vs the period before' },
        { label: 'Net sentiment', value: m.netSentiment === null ? 'n/a' : sign(m.netSentiment, ''), sub: m.beforeNet === null ? 'no earlier reading' : `${sign(m.beforeNet, '')} before` },
        { label: 'Planned posts', value: String(m.plan.total), sub: `${m.plan.byStatus.posted || 0} marked posted` },
    ]);
    k.heading('Coverage during the campaign');
    k.daily(m.byDay.map((d) => ({ day: d.day, n: d.n } as any)), { title: 'Mentions per day', series: 'Mentions' });
    k.mixBar({ Positive: m.sentiment.Positive, Neutral: m.sentiment.Neutral, Negative: m.sentiment.Negative } as any, 'Sentiment of the coverage');
    k.bars('Outlets carrying the story', m.topSources.map((s) => ({ name: decodeEntities(s.source), n: s.n })), 'No outlets in this period.');
    if (m.shareOfVoice.length > 1) k.bars('Share of voice against rivals', m.shareOfVoice.map((v) => ({ name: v.name, n: v.mentions, label: v.share === null ? '' : `${v.share}%`, highlight: !!v.isClient })), 'No rivals set.');
    if (m.plan.total) { k.heading('Content plan', 'What was planned for this campaign. Nothing is posted from the app.'); k.bullets([...Object.entries(m.plan.byStatus).map(([s, n]) => ({ text: `${n} ${s}`, tag: s.toUpperCase() })), ...Object.entries(m.plan.byChannel).map(([c, n]) => ({ text: `${n} on ${c}` }))]); }
    if (m.latest.length) { k.heading('Latest coverage'); k.table(['Date', 'Headline', 'Outlet', 'Tone'], m.latest.map((l) => [day(l.publishedAt), decodeEntities(l.title), decodeEntities(l.source || ''), l.sentiment || 'Untagged']), [0.12, 0.56, 0.18, 0.14]); }
    k.about([
        ['What this measures', 'Stories in the stored archive that name the client, counted over the campaign dates and over the equal period just before. A rise shows more coverage, not that the campaign caused it.'],
        ['Limits to keep in mind', `Sentiment is AI tagged unless a person reviewed it. ${m.truncated ? 'The period held more stories than one request examines, so counts are a floor. ' : ''}Add platform figures from the channels themselves before reporting reach or engagement.`],
        ['This report', `Reference ${m.reference}. Prepared ${m.generated}${m.org ? ` for ${m.org}` : ''}. Confidential.`],
    ]);
    return k.finish('Campaign Performance', m.client, m.reference, m.org);
}

function ago(t: number) { const s = Math.max(0, Math.floor(Date.now() / 1000) - t); return s < 3600 ? `${Math.max(1, Math.round(s / 60))} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : s < 86400 * 60 ? `${Math.round(s / 86400)} d ago` : new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }

/** Bars: count per day or month (left axis). With `net`, a line of net sentiment per day (right axis, -100 to +100). Returns the height used. */
function chartDaily(doc: any, x: number, y: number, w: number, h: number, days: BriefingDay[], o: { title: string; series: string; net?: boolean }): number {
    const font = (s: number, c: RGB) => { doc.setFont('helvetica', 'normal'); doc.setFontSize(s); doc.setTextColor(...c); };
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...C.ink); doc.text(o.title, x, y + 11);
    if (!days.length) { font(9.5, C.muted); doc.text('No data in this period yet.', x, y + 30); return 40; }
    const net = !!o.net && days.some((d) => d.net !== null);
    // legend
    doc.setFillColor(...C.bar); doc.rect(x + w - (net ? 190 : 100), y + 4, 8, 8, 'F'); font(8.5, C.body); doc.text(o.series, x + w - (net ? 178 : 88), y + 11);
    if (net) { doc.setDrawColor(...C.amber); doc.setLineWidth(2); doc.line(x + w - 110, y + 8, x + w - 94, y + 8); doc.text('Net sentiment', x + w - 88, y + 11); }
    const top = y + 40, ph = h - 64, px = x + 30, pw = w - (net ? 64 : 36), bottom = top + ph;
    const { max, step } = niceMax(Math.max(0, ...days.map((d) => d.n)));
    doc.setLineWidth(0.5);
    for (let v = 0; v <= max; v += step) { const gy = bottom - (v / max) * ph; doc.setDrawColor(...C.line); doc.line(px, gy, px + pw, gy); font(7.5, C.muted); doc.text(String(v), px - 6, gy + 2.5, { align: 'right' }); }
    if (net) [-100, 0, 100].forEach((v) => { const gy = bottom - ((v + 100) / 200) * ph; font(7.5, C.muted); doc.text((v > 0 ? '+' : '') + v, px + pw + 6, gy + 2.5); });
    const slot = pw / days.length, bw = Math.max(1, Math.min(34, slot * 0.6)), every = Math.ceil(days.length / 8), values = days.length <= 14;
    days.forEach((d, i) => {
        const cx = px + slot * i + slot / 2, bh = (d.n / max) * ph;
        if (d.n > 0) { doc.setFillColor(...C.bar); doc.rect(cx - bw / 2, bottom - bh, bw, bh, 'F'); if (values) { font(7, C.body); doc.text(String(d.n), cx, bottom - bh - 3, { align: 'center' }); } }
        if (i % every === 0 || i === days.length - 1 && every === 1) { font(7.5, C.muted); doc.text(d.label, cx, bottom + 12, { align: 'center' }); }
    });
    if (net) {
        const pts = days.map((d, i) => (d.net === null ? null : [px + slot * i + slot / 2, bottom - ((d.net + 100) / 200) * ph] as [number, number]));
        doc.setDrawColor(...C.amber); doc.setLineWidth(1.8);
        for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; if (a && b) doc.line(a[0], a[1], b[0], b[1]); }
        pts.forEach((p) => { if (p) { doc.setFillColor(...C.amber); doc.circle(p[0], p[1], 2.6, 'F'); } });
        font(7.5, C.muted); doc.text('Net', x + w - 8, top - 14, { align: 'right' });
    }
    font(7.5, C.muted); doc.text(o.series, x, top - 14);
    return h;
}

/** Horizontal stacked bars per sector: positive, neutral, negative, with the total at the end. */
function chartSectors(doc: any, x: number, y: number, w: number, rows: BriefingSector[]): number {
    if (!rows.length) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...C.muted); doc.text('No sector data in this period yet.', x, y + 8); return 18; }
    const label = 130, barW = w - label - 40, max = Math.max(...rows.map((r) => r.total)), rh = 22;
    rows.forEach((r, i) => {
        const ry = y + i * rh;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...C.ink); doc.text(doc.splitTextToSize(r.name, label - 10)[0], x, ry + 11);
        let bx = x + label; ([['pos', C.pos], ['neu', C.neu], ['neg', C.neg]] as [keyof BriefingSector, RGB][]).forEach(([k, c]) => { const v = r[k] as number, bw = (v / max) * barW; if (bw > 0) { doc.setFillColor(...c); doc.rect(bx, ry + 2, bw, 12, 'F'); } bx += bw; });
        doc.setTextColor(...C.body); doc.setFontSize(8.5); doc.text(String(r.total), bx + 6, ry + 11);
    });
    return rows.length * rh;
}

/** Horizontal bars with a value at the end; a highlighted row (the client) is drawn in amber. */
function chartBars(doc: any, x: number, y: number, w: number, rows: { name: string; n: number; label?: string; highlight?: boolean }[], empty: string): number {
    if (!rows.length) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...C.muted); doc.text(empty, x, y + 8); return 18; }
    const label = 150, barW = w - label - 70, max = Math.max(1, ...rows.map((r) => r.n)), rh = 22;
    rows.forEach((r, i) => {
        const ry = y + i * rh;
        doc.setFont('helvetica', r.highlight ? 'bold' : 'normal'); doc.setFontSize(9); doc.setTextColor(...C.ink); doc.text(doc.splitTextToSize(latinOnly(r.name) ? r.name : 'Other', label - 10)[0], x, ry + 11);
        const bw = Math.max(1, (r.n / max) * barW); doc.setFillColor(...(r.highlight ? C.amber : C.bar)); doc.rect(x + label, ry + 2, bw, 12, 'F');
        doc.setFont('helvetica', 'normal'); doc.setTextColor(...C.body); doc.setFontSize(8.5); doc.text(r.label || String(r.n), x + label + bw + 6, ry + 11);
    });
    return rows.length * rh;
}

/** Text in scripts the PDF fonts lack (Chinese, Tamil...) drawn by the browser into an image at 3x, wrapped to `w`. Returns the height used. */
function scriptImage(doc: any, s: string, x: number, y: number, w: number, sizePt: number, c: RGB, bold: boolean, link?: string): number {
    if (typeof document === 'undefined') return 0;
    const k = 3, px = sizePt * k, cv = document.createElement('canvas'), cx = cv.getContext('2d');
    if (!cx) return 0;
    const fontCss = `${bold ? 700 : 400} ${px}px "IBM Plex Sans", "Noto Sans", "Segoe UI", "Microsoft YaHei", "Nirmala UI", sans-serif`;
    cx.font = fontCss;
    const maxPx = w * k, lines: string[] = []; let line = '';
    for (const ch of Array.from(s)) { const test = line + ch; if (cx.measureText(test).width > maxPx && line) { lines.push(line); line = ch.trimStart(); } else line = test; }
    if (line) lines.push(line);
    const lh = px * 1.35; cv.width = Math.ceil(Math.min(maxPx, Math.max(...lines.map((l) => cx.measureText(l).width)) + 4)); cv.height = Math.ceil(lines.length * lh + px * 0.3);
    const cx2 = cv.getContext('2d')!; cx2.font = fontCss; cx2.fillStyle = `rgb(${c.join(',')})`; cx2.textBaseline = 'top';
    lines.forEach((l, i) => cx2.fillText(l, 0, i * lh));
    const wPt = cv.width / k, hPt = cv.height / k;
    doc.addImage(cv.toDataURL('image/png'), 'PNG', x, y + sizePt * 0.15, wPt, hPt);
    if (link) doc.link(x, y, wPt, hPt, { url: link });
    return hPt + 2;
}

// ==================================================================== Visual Intelligence (one image)
export interface ImageModel {
    org: string; client: string; reference: string; generated: string;
    image: string | null; imageW: number; imageH: number; // a JPEG or PNG data URL, already shrunk by the browser
    description: string; objects: string[]; safety: string; // Safe | Neutral | High-Risk
    // The fuller analysis. All optional, so a report built from a shorter result still draws.
    reasoning?: string; text?: string[]; people?: string; riskChecks?: { check: string; severity: string; details: string }[];
    suitableFor?: string[]; avoidFor?: string[]; actions?: string[]; confidence?: string; limitations?: string;
}
const SEVERITY_COLOR: Record<string, RGB> = { High: C.neg, Medium: C.amber, Low: C.neu, None: C.pos };
const SAFETY: Record<string, RGB> = { Safe: C.pos, Neutral: C.bar, 'High-Risk': C.neg };
export function buildImagePdf(jsPDF: any, m: ImageModel): any {
    const k = new Kit(jsPDF);
    k.cover('Visual Intelligence Report', 'Image analysis and brand-safety review', [['Organisation', m.org], ['Client', m.client], ['Generated', m.generated], ['Reference', m.reference]]);
    k.statusBox(`Brand safety: ${m.safety}  ·  AI estimate`, SAFETY[m.safety] || C.bar,
        m.safety === 'High-Risk' ? 'The model saw something that may put the brand at risk if this image is used or shared. Check it before acting.'
            : m.safety === 'Safe' ? 'The model saw nothing that puts the brand at risk. A person should still check before the image is used.'
                : 'The model saw nothing clearly positive or risky for the brand. A person should check before the image is used.');
    const LEVEL: Record<string, number> = { None: 0, Low: 1, Medium: 2, High: 3 };
    const checks = m.riskChecks || [];
    const worst = checks.reduce((a, c) => ((LEVEL[c.severity] ?? 0) > (LEVEL[a] ?? 0) ? c.severity : a), 'None');
    const flagged = checks.filter((c) => c.severity !== 'None').length;
    k.kpis([
        { label: 'Brand safety', value: m.safety, sub: 'AI estimate', tone: m.safety === 'High-Risk' ? 'bad' : m.safety === 'Safe' ? 'good' : '' },
        { label: 'Highest risk found', value: checks.length ? worst : 'n/a', sub: checks.length ? `across ${checks.length} checks` : 'checks not returned', tone: worst === 'High' ? 'bad' : '' },
        { label: 'Checks flagged', value: checks.length ? `${flagged} of ${checks.length}` : 'n/a', sub: 'Low, Medium or High', tone: flagged ? 'bad' : checks.length ? 'good' : '' },
        { label: 'Model confidence', value: m.confidence || 'n/a', sub: 'how clearly it could judge' },
    ]);
    if (m.image && m.imageW && m.imageH) {
        const maxW = CONTENT_W, maxH = 260, s = Math.min(maxW / m.imageW, maxH / m.imageH), w = m.imageW * s, h = m.imageH * s;
        k.need(h + 10);
        try { k.doc.addImage(m.image, m.image.startsWith('data:image/png') ? 'PNG' : 'JPEG', M + (CONTENT_W - w) / 2, k.y, w, h); } catch { /* an unreadable image is left out, the text still stands */ }
        k.color(C.line, 'draw'); k.doc.setLineWidth(0.6); k.doc.rect(M + (CONTENT_W - w) / 2, k.y, w, h, 'S');
        k.y += h + 22;
    }
    k.heading('What the image shows (AI estimate)', 'Written by an AI model from the picture alone. It can be wrong: check it before quoting.');
    k.y += k.para(m.description, M, CONTENT_W, 10.5, 'normal', C.ink) + 12;
    if (m.people) k.y += k.para(m.people, M, CONTENT_W, 10, 'normal', C.body) + 12;
    k.heading('Identified objects and concepts', m.objects.length ? `${m.objects.length} named by the model.` : undefined);
    if (!m.objects.length) { k.font(10, 'normal', C.muted); k.doc.text('No objects were identified.', M, k.y + 10); k.y += 24; }
    else {
        const half = Math.ceil(m.objects.length / 2), colW = CONTENT_W / 2 - 10;
        for (let i = 0; i < half; i++) {
            // Each row is as tall as its longer item, so a name that wraps to two lines never runs into the next row.
            const pair = [m.objects[i], m.objects[i + half]].map((o) => (o ? decodeEntities(o.charAt(0).toUpperCase() + o.slice(1)) : ''));
            k.font(10, 'normal', C.ink);
            const rowH = Math.max(...pair.map((o) => (o ? k.doc.splitTextToSize(o, colW - 12).length : 1))) * 13 + 4;
            k.need(rowH); const y0 = k.y;
            pair.forEach((o, c) => { if (!o) return; k.y = y0; k.font(10, 'normal', C.ink); k.doc.text('•', M + c * (colW + 20), y0 + 10); k.para(o, M + 12 + c * (colW + 20), colW - 12, 10, 'normal', C.ink, 1.3); });
            k.y = y0 + rowH;
        }
    }
    const dec = (a?: string[]) => (a || []).map((t) => ({ text: decodeEntities(t) }));
    if (m.text?.length) { k.heading('Text seen in the image', 'Copied as the model read it. Check against the original.'); k.bullets(dec(m.text)); }
    if (m.reasoning) { k.heading('Why this brand-safety rating'); k.y += k.para(m.reasoning, M, CONTENT_W, 10.5, 'normal', C.ink) + 12; }
    if (m.riskChecks?.length) {
        k.heading('Risk checks', 'Each check is an AI reading of the picture, rated None, Low, Medium or High.');
        k.levelBars('Risk profile', m.riskChecks.map((c) => ({ name: c.check, level: LEVEL[c.severity] ?? 0, label: c.severity === 'None' ? 'Clear' : c.severity, color: SEVERITY_COLOR[c.severity] || C.bar })));
        k.bullets(m.riskChecks.map((c) => ({ text: `${decodeEntities(c.check)}. ${decodeEntities(c.details)}`, tag: c.severity === 'None' ? 'CLEAR' : c.severity, tone: SEVERITY_COLOR[c.severity] || C.bar })));
    }
    if (m.suitableFor?.length) { k.heading('Suitable for'); k.bullets(dec(m.suitableFor)); }
    if (m.avoidFor?.length) { k.heading('Avoid using for'); k.bullets(dec(m.avoidFor)); }
    if (m.actions?.length) { k.heading('Recommended actions', 'Most important first.'); k.bullets(dec(m.actions).map((b, i) => ({ ...b, tag: `STEP ${i + 1}` }))); }
    if (m.confidence || m.limitations) { k.heading('Confidence and limits'); k.y += k.para(`${m.confidence ? `${m.confidence} confidence. ` : ''}${decodeEntities(m.limitations || '')}`, M, CONTENT_W, 10.5, 'normal', C.ink) + 12; }
    k.about([
        ['How the analysis works', 'The uploaded image is sent to an AI vision model, which describes it, names the objects and concepts it sees, and rates brand safety as Safe, Neutral or High-Risk. The image is not compared with stored news coverage.'],
        ['How to read the rating', 'Safe: nothing seen that puts the brand at risk. Neutral: nothing clearly positive or risky. High-Risk: something that may harm the brand if the image is used or shared. The rating is an AI opinion, not a finding.'],
        ['Limits to keep in mind', 'The model can misread people, text, logos and context, and it does not identify who people are. It does not say whether an image is real or AI-made. A person should check the image before it is used, published or sent.'],
        ['This report', `Reference ${m.reference}. Generated ${m.generated}${m.org ? ` for ${m.org}` : ''}. Confidential: prepared for the organisation named above.`],
    ]);
    return k.finish('Visual Intelligence Report', m.client, m.reference, m.org);
}

// ==================================================================== Audio and video clip
export interface ClipModel {
    org: string; client: string; reference: string; generated: string;
    kind: 'audio' | 'video'; source: string; language: string; durationSec: number; addedLabel: string;
    summary: string; topics: string[];
    mentions: { time: string; entity: string; sentiment: string; confidence: string; via: string; context: string }[];
    chapters: { time: string; title: string }[]; quotes: { time: string; text: string }[]; talkingPoints: string[];
    action: string; clients: string[];
    transcript: { time: string; text: string }[];
    onScreen: string[];
    /** The video's visual analysis, when it has one (see functions/_lib/video-visual.js). */
    visual?: ClipVisual | null;
}
export interface ClipVisual {
    framesRead?: number; framesAnalysed?: number; brandSafety?: string; worst?: string; flagged?: number;
    frames?: { t: number; thumb?: string; description?: string; people?: string; text?: string[]; logos?: string[]; worst?: string }[];
    riskChecks?: { check: string; severity: string; details: string; t?: number }[];
    text?: string[]; logos?: string[];
}

export function buildClipPdf(jsPDF: any, m: ClipModel): any {
    const k = new Kit(jsPDF);
    const isVideo = m.kind === 'video';
    const title = isVideo ? 'Video Coverage' : 'Audio Coverage';
    const count = (s: string) => m.mentions.filter((x) => x.sentiment === s && x.via !== 'screen').length;
    const spoken = m.mentions.filter((x) => x.via !== 'screen'), screen = m.mentions.filter((x) => x.via === 'screen');
    const pos = count('Positive'), neu = count('Neutral'), neg = count('Negative');
    const dur = `${Math.floor(m.durationSec / 60)}:${String(Math.round(m.durationSec % 60)).padStart(2, '0')}`;
    k.cover(title, `${m.source || 'Clip'}: what was said${isVideo ? ' and shown' : ''}, and what it means for ${m.client || m.org || 'your organisation'}`, [['Organisation', m.org], ['Client', m.client], ['Source', m.source], ['Length', dur], ['Added', m.addedLabel], ['Prepared', m.generated], ['Reference', m.reference]]);

    // The point first: what to do, for whom.
    const who = m.clients.length ? m.clients.join(', ') : '';
    k.statusBox(who ? `Recommended next step for ${who}` : 'Recommended next step', neg ? C.neg : C.amber,
        m.action ? `${m.action} (AI estimate)` : who ? `${who} ${m.clients.length === 1 ? 'is' : 'are'} named in this clip. Listen to the passages below before deciding what to do.` : 'None of your clients are named in this clip. Chapters and quotes below show what was covered.');
    k.kpis([
        { label: 'Length', value: dur, sub: isVideo ? 'video, read through its sound' : 'audio' },
        { label: 'Client mentions', value: String(spoken.length), sub: spoken.length ? `${pos} positive, ${neu} neutral, ${neg} negative` : 'in the spoken words', tone: neg > pos ? 'bad' : pos > neg ? 'good' : '' },
        { label: isVideo ? 'Seen on screen' : 'Chapters', value: String(isVideo ? screen.length : m.chapters.length), sub: isVideo ? 'client names or logos in six frames' : 'topic changes' },
        { label: 'Language', value: m.language && m.language !== 'auto' ? m.language.toUpperCase() : 'Auto', sub: 'as set when added' },
    ]);

    if (m.summary) { k.sub('Summary'); k.y += k.para(`${m.summary} (AI estimate)`, M, CONTENT_W, 10.5, 'normal', C.ink) + 8; }
    if (m.topics.length) { k.sub('Topics'); k.bullets(m.topics.map((t) => ({ text: t }))); k.y += 4; }
    if (spoken.length) k.mixBar({ Positive: pos, Neutral: neu, Negative: neg }, 'How the clip speaks about your clients');

    const v = isVideo && m.visual && Array.isArray(m.visual.frames) && m.visual.frames.length ? m.visual : null;
    if (v) {
        const LEVEL: Record<string, number> = { None: 0, Low: 1, Medium: 2, High: 3 };
        const checks = v.riskChecks || [], frames = v.frames || [], mm = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;
        k.newPage();
        k.heading('Visual analysis (AI estimate)', `What ${v.framesAnalysed ?? frames.length} still frames from the video show, read by an AI vision model. Only these moments were looked at.`);
        k.kpis([
            { label: 'Brand safety', value: v.brandSafety || 'Neutral', sub: 'worst frame decides', tone: v.brandSafety === 'High-Risk' ? 'bad' : v.brandSafety === 'Safe' ? 'good' : '' },
            { label: 'Highest risk found', value: v.worst || 'None', sub: `across ${checks.length} checks`, tone: v.worst === 'High' ? 'bad' : '' },
            { label: 'Checks flagged', value: `${v.flagged ?? 0} of ${checks.length}`, sub: 'Low, Medium or High', tone: v.flagged ? 'bad' : 'good' },
            { label: 'Frames read', value: `${v.framesAnalysed ?? frames.length} of ${v.framesRead ?? frames.length}`, sub: 'moments in the clip' },
        ]);
        // A strip of the frames that were looked at, with the time and the worst risk seen in each.
        const per = Math.min(3, frames.length), gap = 10, fw = (CONTENT_W - gap * (per - 1)) / per, fh = fw * 0.5625 + 38;
        for (let i = 0; i < frames.length; i += per) {
            const row = frames.slice(i, i + per);
            k.need(fh + 12); const y0 = k.y;
            row.forEach((f, j) => {
                const x = M + j * (fw + gap), c = SEVERITY_COLOR[f.worst || 'None'] || C.pos;
                k.color(C.panel, 'fill'); k.doc.roundedRect(x, y0, fw, fh, 4, 4, 'F');
                if (f.thumb) { try { k.doc.addImage(`data:image/jpeg;base64,${f.thumb}`, 'JPEG', x, y0, fw, fw * 0.5625); } catch { /* the caption still stands */ } }
                k.color(c, 'fill'); k.doc.rect(x, y0 + fw * 0.5625, fw, 2.5, 'F');
                k.font(8, 'bold', c); k.doc.text(`${mm(Number(f.t) || 0)}  ·  ${(f.worst || 'None') === 'None' ? 'CLEAR' : String(f.worst).toUpperCase()}`, x + 6, y0 + fw * 0.5625 + 15);
                k.font(7.5, 'normal', C.body); k.doc.splitTextToSize(decodeEntities(f.description || ''), fw - 12).slice(0, 2).forEach((l: string, n: number) => k.doc.text(l, x + 6, y0 + fw * 0.5625 + 26 + n * 9));
            });
            k.y = y0 + fh + 10;
        }
        k.y += 6;
        if (checks.length) {
            k.levelBars('Risk profile', checks.map((c) => ({ name: c.check, level: LEVEL[c.severity] ?? 0, label: c.severity === 'None' ? 'Clear' : c.severity, color: SEVERITY_COLOR[c.severity] || C.bar })));
            const flaggedList = checks.filter((c) => c.severity !== 'None');
            if (flaggedList.length) { k.sub('What was flagged'); k.bullets(flaggedList.map((c) => ({ text: `${decodeEntities(c.check)}. ${decodeEntities(c.details)} Seen at ${mm(Number(c.t) || 0)}.`, tag: c.severity, tone: SEVERITY_COLOR[c.severity] || C.bar }))); }
        }
        if (v.text?.length) { k.sub('Text seen on screen'); k.bullets(v.text.map((t) => ({ text: decodeEntities(t) }))); }
        if (v.logos?.length) { k.sub('Logos seen'); k.bullets(v.logos.map((t) => ({ text: decodeEntities(t) }))); }
        k.y += k.para('The AI does not identify people and does not say whether the video is real or edited. Anything shown between the sampled moments is missed.', M, CONTENT_W, 9, 'normal', C.muted, 1.3) + 6;
    }

    if (m.chapters.length || m.quotes.length || m.talkingPoints.length) {
        k.newPage();
        if (m.chapters.length) { k.heading('Chapters', 'Where the clip changes subject. Times are from the start.'); k.table(['Time', 'Topic'], m.chapters.map((c) => [c.time, c.title]), [0.14, 0.86]); }
        if (m.quotes.length) { k.sub('Key quotes'); k.table(['Time', 'Said'], m.quotes.map((q) => [q.time, `“${q.text}”`]), [0.14, 0.86]); }
        if (m.talkingPoints.length) { k.sub('Be ready to respond to'); k.bullets(m.talkingPoints.map((t) => ({ text: t }))); }
    }

    if (m.mentions.length) {
        k.newPage();
        k.heading('Where your clients are named', 'Each mention with its time, the AI rating of how it was said, and the passage. Listen before you rely on a rating.');
        k.table(['Time', 'Client', 'Rating', 'Passage'], m.mentions.map((x) => [x.time, x.entity, x.via === 'screen' ? 'On screen' : `${x.sentiment}${x.confidence ? ' ' + x.confidence : ''}`, x.context]), [0.09, 0.19, 0.17, 0.55]);
    }
    if (m.onScreen.length) { k.sub('Text and logos seen on screen'); k.bullets(m.onScreen.map((t) => ({ text: t }))); }

    if (m.transcript.length) {
        k.newPage();
        k.heading('Transcript', 'Machine transcription. Names and numbers can be wrong: check them against the recording.');
        k.table(['Time', 'Text'], m.transcript.map((t) => [t.time, t.text]), [0.1, 0.9]);
    }
    k.about([
        ['How this was made', 'The sound was transcribed by an AI speech model. Your clients’ names were searched for in the transcript, and each mention was rated by an AI model. For video, still frames were read for on-screen text and logos; these are marked as seen on screen and carry no rating.'],
        ['Limits to keep in mind', 'Transcripts, ratings, chapters, quotes and the recommended next step are AI estimates. Quotes are checked against the transcript word for word, but the transcript itself can contain errors. Confirm with the recording before you quote or respond.'],
        ['This report', `Reference ${m.reference}. Prepared ${m.generated}${m.org ? ` for ${m.org}` : ''}. Confidential: for the organisation named above.`],
    ]);
    return k.finish(title, m.client, m.reference, m.org);
}
