// The Executive Briefing as a real report: text, tables and vector charts drawn from the dashboard's data with jsPDF.
// Nothing on screen is photographed. Text in Latin script is real PDF text (selectable, searchable); a headline in Chinese or Tamil,
// which the built-in PDF fonts cannot show, is drawn into a small image by the browser instead (see `scriptImage`).

export interface BriefingDay { label: string; n: number; net: number | null }
export interface BriefingSector { name: string; pos: number; neu: number; neg: number; total: number }
export interface BriefingItem { title: string; url: string; source: string; publishedAt: number; sector?: string; sentiment?: string }
export interface BriefingModel {
    org: string; client: string; reference: string; generated: string; periodLabel: string;
    status: { k: string; label: string }; heroLine: string; glance: string[];
    kpis: { label: string; value: string; sub: string; tone?: 'good' | 'bad' | '' }[];
    mix: { Positive: number; Neutral: number; Negative: number };
    days: BriefingDay[]; sectors: BriefingSector[]; outlets: { name: string; n: number }[];
    watch: BriefingItem[]; latest: BriefingItem[]; aiSummary: string; notes: string[]; taggedShare: number | null;
}

type RGB = [number, number, number];
const C: Record<string, RGB> = {
    ink: [15, 23, 42], body: [51, 65, 85], muted: [100, 116, 139], line: [226, 232, 240], panel: [248, 250, 252],
    amber: [245, 158, 11], pos: [22, 163, 74], neu: [148, 163, 184], neg: [220, 38, 38], bar: [71, 85, 105],
};
const STATUS: Record<string, RGB> = { good: [22, 163, 74], stable: [71, 85, 105], watch: [220, 38, 38], collecting: [100, 116, 139] };
const PAGE_W = 595.28, PAGE_H = 841.89, M = 44, CONTENT_W = PAGE_W - 2 * M, TOP = 64, BOTTOM = PAGE_H - 48;

/** Round chart maxima up to a readable step: 0, 5, 10, 20, 25, 50, 100, 200, 250, 500... */
export function niceMax(v: number): { max: number; step: number } {
    if (!(v > 0)) return { max: 4, step: 1 };
    const raw = v / 4, pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((f) => f * pow).find((s) => s >= raw) || 10 * pow;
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

export function buildBriefingPdf(jsPDF: any, m: BriefingModel): any {
    const doc = new jsPDF({ orientation: 'p', unit: 'pt', format: 'a4', compress: true });
    const color = (c: RGB, kind: 'text' | 'fill' | 'draw' = 'text') => (kind === 'text' ? doc.setTextColor(...c) : kind === 'fill' ? doc.setFillColor(...c) : doc.setDrawColor(...c));
    const font = (size: number, style: 'normal' | 'bold' = 'normal', c: RGB = C.body) => { doc.setFont('helvetica', style); doc.setFontSize(size); color(c); };
    let y = TOP;
    const newPage = () => { doc.addPage(); y = TOP; };
    const need = (h: number) => { if (y + h > BOTTOM) newPage(); };

    /** Text that wraps to `w`; Chinese/Tamil text becomes a crisp image. Returns the height used. */
    const para = (s: string, x: number, w: number, size: number, style: 'normal' | 'bold' = 'normal', c: RGB = C.body, lh = 1.4, link?: string) => {
        if (!latinOnly(s)) return scriptImage(doc, s, x, y, w, size, c, style === 'bold', link);
        font(size, style, c);
        const lines: string[] = doc.splitTextToSize(s, w);
        lines.forEach((ln, i) => {
            const ly = y + size + i * size * lh;
            doc.text(ln, x, ly);
            if (link) doc.link(x, ly - size, Math.min(w, doc.getTextWidth(ln)), size * 1.2, { url: link });
        });
        return lines.length * size * lh;
    };
    const heading = (s: string, sub?: string) => {
        need(60); font(15, 'bold', C.ink); doc.text(s, M, y + 15); y += 22;
        if (sub) { font(9, 'normal', C.muted); doc.text(sub, M, y + 9); y += 16; }
        color(C.line, 'draw'); doc.setLineWidth(0.6); doc.line(M, y, M + CONTENT_W, y); y += 12;
    };

    // ---------------------------------------------------------------- page 1: cover and summary
    color(C.amber, 'fill'); doc.rect(M, 40, 56, 4, 'F');
    font(11, 'bold', C.ink); doc.text('PRVAIL', M, 64);
    font(9, 'normal', C.muted); doc.text('Communications intelligence report', M, 78);
    font(30, 'bold', C.ink); doc.text('Executive Briefing', M, 118);
    font(12, 'normal', C.body); doc.text(`Malaysia media coverage, ${m.periodLabel}`, M, 138);
    y = 156;
    const meta: [string, string][] = [['Organisation', m.org], ['Client', m.client || 'All coverage'], ['Period', m.periodLabel], ['Generated', m.generated], ['Reference', m.reference]];
    color(C.panel, 'fill'); doc.roundedRect(M, y, CONTENT_W, meta.length * 18 + 16, 6, 6, 'F');
    meta.forEach(([k, v], i) => { font(9, 'normal', C.muted); doc.text(k, M + 14, y + 22 + i * 18); font(9.5, 'normal', C.ink); if (latinOnly(v)) doc.text(v, M + 110, y + 22 + i * 18); else { const yy = y; y = y + 12 + i * 18; scriptImage(doc, v, M + 110, y, CONTENT_W - 130, 9.5, C.ink, false); y = yy; } });
    y += meta.length * 18 + 32;

    // status box
    const st = STATUS[m.status.k] || C.bar;
    font(10.5, 'normal', C.body); const heroLines: string[] = doc.splitTextToSize(m.heroLine, CONTENT_W - 32);
    const boxH = 46 + heroLines.length * 15;
    color(C.panel, 'fill'); doc.roundedRect(M, y, CONTENT_W, boxH, 6, 6, 'F');
    color(st, 'fill'); doc.rect(M, y, 4, boxH, 'F');
    font(9, 'bold', st); doc.text(m.status.label.toUpperCase(), M + 16, y + 20);
    font(10.5, 'normal', C.ink); heroLines.forEach((l, i) => doc.text(l, M + 16, y + 38 + i * 15));
    y += boxH + 22;

    // KPI tiles
    const gap = 10, tw = (CONTENT_W - gap * (m.kpis.length - 1)) / m.kpis.length, th = 78;
    m.kpis.forEach((k, i) => {
        const x = M + i * (tw + gap);
        color(C.line, 'draw'); doc.setLineWidth(0.8); doc.roundedRect(x, y, tw, th, 6, 6, 'S');
        font(8, 'normal', C.muted); doc.text(doc.splitTextToSize(k.label, tw - 20)[0], x + 10, y + 16);
        font(20, 'bold', k.tone === 'good' ? C.pos : k.tone === 'bad' ? C.neg : C.ink); doc.text(k.value, x + 10, y + 42);
        font(7.5, 'normal', C.muted); doc.splitTextToSize(k.sub, tw - 20).slice(0, 2).forEach((l: string, j: number) => doc.text(l, x + 10, y + 56 + j * 9));
    });
    y += th + 26;

    if (m.glance.length) {
        heading('In brief', 'Written from the numbers in this report by fixed rules. No AI model is involved.');
        m.glance.forEach((g) => { need(30); font(10.5, 'normal', C.ink); doc.text('•', M + 2, y + 10.5); y += para(g, M + 14, CONTENT_W - 14, 10.5, 'normal', C.ink) + 4; });
    }

    if (m.aiSummary) {
        y += 8;
        heading('This week at a glance (AI estimate)', 'Written by an AI model from the stored headlines. It can be wrong: check the headlines in this report.');
        y += para(m.aiSummary, M, CONTENT_W, 10.5, 'normal', C.ink) + 10;
    }

    // ---------------------------------------------------------------- page 2: charts
    newPage();
    heading('Coverage and sentiment', `Tagged news articles, ${m.periodLabel}. Sentiment is an AI estimate from headlines.`);
    y += chartDaily(doc, M, y, CONTENT_W, 200, m.days) + 18;

    need(90); font(11, 'bold', C.ink); doc.text('Sentiment mix', M, y + 11); y += 22;
    const mixVals = [m.mix.Positive, m.mix.Neutral, m.mix.Negative], pct = percentParts(mixVals), totalMix = mixVals.reduce((a, b) => a + b, 0);
    if (totalMix) {
        let x = M; const cols = [C.pos, C.neu, C.neg];
        mixVals.forEach((v, i) => { const w = (v / totalMix) * CONTENT_W; if (w > 0) { color(cols[i], 'fill'); doc.rect(x, y, w, 18, 'F'); } x += w; });
        y += 30;
        ['Positive', 'Neutral', 'Negative'].forEach((lbl, i) => { const lx = M + i * 150; color(cols[i], 'fill'); doc.rect(lx, y - 7, 8, 8, 'F'); font(9.5, 'normal', C.ink); doc.text(`${lbl} ${pct[i]}%  (${mixVals[i]})`, lx + 13, y); });
        y += 22;
    } else { font(9.5, 'normal', C.muted); doc.text('No tagged articles in this period yet.', M, y + 8); y += 22; }

    need(60 + m.sectors.length * 22); font(11, 'bold', C.ink); doc.text('Most covered sectors', M, y + 11); y += 20;
    y += chartSectors(doc, M, y, CONTENT_W, m.sectors) + 10;

    // ---------------------------------------------------------------- page 3: who covered it, and what to read
    newPage();
    heading('Who is covering it', `Articles per outlet, ${m.periodLabel}.`);
    y += chartOutlets(doc, M, y, CONTENT_W, m.outlets) + 16;

    const itemList = (title: string, sub: string, items: BriefingItem[], empty: string) => {
        heading(title, sub);
        if (!items.length) { font(10, 'normal', C.muted); doc.text(empty, M, y + 10); y += 24; return; }
        items.forEach((it, i) => {
            need(44);
            font(9, 'bold', C.muted); doc.text(String(i + 1), M, y + 10);
            y += para(it.title, M + 18, CONTENT_W - 18, 10.5, 'bold', C.ink, 1.3, it.url);
            const meta2 = [it.source, ago(it.publishedAt), it.sector, it.sentiment].filter(Boolean).join('  ·  ');
            y += para(meta2, M + 18, CONTENT_W - 18, 8.5, 'normal', it.sentiment === 'Negative' ? C.neg : C.muted, 1.3) + 8;
        });
        y += 6;
    };
    itemList('Needs attention', 'Recent headlines tagged Negative. Open each one before acting: tags are AI estimates.', m.watch, 'No recent headline is tagged Negative.');
    itemList('Latest headlines', 'The newest stored coverage. Titles link to the original article.', m.latest, 'No headlines stored yet.');

    // ---------------------------------------------------------------- last page: method
    newPage();
    heading('About this report');
    const about: [string, string][] = [
        ['Where the data comes from', 'Coverage is collected from Malaysian news outlets and stored with a link to the original article. Counts, shares and trends are calculated from that stored coverage for the period shown.'],
        ['How tags are assigned', `Sector, sentiment and audience labels are assigned automatically by AI from headlines${m.taggedShare === null ? '' : ` (${m.taggedShare}% of articles in the period are tagged)`}. They can be wrong. Where your team has reviewed a tag, the correction is used in your own figures.`],
        ['How to read the measures', 'Measures follow the AMEC Barcelona Principles 4.0: outputs, outcomes and impact are reported separately, and no advertising value equivalents are used. Net sentiment is positive minus negative as a share of tagged articles, from -100 to +100. Small samples swing widely.'],
        ['Limits to keep in mind', 'Coverage is mainly news. It is not public opinion and not polling. An AI opinion is not proof.'],
        ...m.notes.map((n): [string, string] => ['Note', n]),
        ['This report', `Reference ${m.reference}. Generated ${m.generated}${m.org ? ` for ${m.org}` : ''}. Confidential: prepared for the organisation named above.`],
    ];
    about.forEach(([h, t]) => { need(70); font(10.5, 'bold', C.ink); doc.text(h, M, y + 11); y += 17; y += para(t, M, CONTENT_W, 10, 'normal', C.body) + 12; });

    // ---------------------------------------------------------------- running header and footer
    const pages = doc.internal.getNumberOfPages();
    for (let p = 1; p <= pages; p++) {
        doc.setPage(p);
        if (p > 1) { font(8, 'bold', C.amber); doc.text('PRVAIL', M, 34); font(8, 'normal', C.muted); doc.text(`Executive Briefing${m.client ? '  ·  ' + (latinOnly(m.client) ? m.client : '') : ''}`, PAGE_W - M, 34, { align: 'right' }); color(C.line, 'draw'); doc.setLineWidth(0.5); doc.line(M, 42, PAGE_W - M, 42); }
        color(C.line, 'draw'); doc.setLineWidth(0.5); doc.line(M, PAGE_H - 36, PAGE_W - M, PAGE_H - 36);
        font(7.5, 'normal', C.muted); doc.text(`Ref ${m.reference}`, M, PAGE_H - 24); doc.text(`Confidential${m.org ? '  ·  ' + m.org : ''}`, PAGE_W / 2, PAGE_H - 24, { align: 'center' }); doc.text(`Page ${p} of ${pages}`, PAGE_W - M, PAGE_H - 24, { align: 'right' });
    }
    return doc;

    function ago(t: number) { const s = Math.max(0, Math.floor(Date.now() / 1000) - t); return s < 3600 ? `${Math.max(1, Math.round(s / 60))} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; }
}

/** Bars: articles per day (left axis). Line: net sentiment per day (right axis, -100 to +100). Returns the height used. */
function chartDaily(doc: any, x: number, y: number, w: number, h: number, days: BriefingDay[]): number {
    const font = (s: number, c: RGB) => { doc.setFont('helvetica', 'normal'); doc.setFontSize(s); doc.setTextColor(...c); };
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...C.ink); doc.text('Articles and net sentiment by day', x, y + 11);
    // legend
    doc.setFillColor(...C.bar); doc.rect(x + w - 190, y + 4, 8, 8, 'F'); font(8.5, C.body); doc.text('Articles', x + w - 178, y + 11);
    doc.setDrawColor(...C.amber); doc.setLineWidth(2); doc.line(x + w - 120, y + 8, x + w - 104, y + 8); doc.text('Net sentiment', x + w - 98, y + 11);
    const top = y + 40, ph = h - 64, px = x + 30, pw = w - 64, bottom = top + ph;
    const { max, step } = niceMax(Math.max(0, ...days.map((d) => d.n)));
    doc.setLineWidth(0.5);
    for (let v = 0; v <= max; v += step) { const gy = bottom - (v / max) * ph; doc.setDrawColor(...C.line); doc.line(px, gy, px + pw, gy); font(7.5, C.muted); doc.text(String(v), px - 6, gy + 2.5, { align: 'right' }); }
    [-100, 0, 100].forEach((v) => { const gy = bottom - ((v + 100) / 200) * ph; font(7.5, C.muted); doc.text((v > 0 ? '+' : '') + v, px + pw + 6, gy + 2.5); });
    const slot = pw / Math.max(1, days.length), bw = Math.min(34, slot * 0.6);
    days.forEach((d, i) => {
        const cx = px + slot * i + slot / 2, bh = (d.n / max) * ph;
        if (d.n > 0) { doc.setFillColor(...C.bar); doc.rect(cx - bw / 2, bottom - bh, bw, bh, 'F'); font(7, C.body); doc.text(String(d.n), cx, bottom - bh - 3, { align: 'center' }); }
        font(7.5, C.muted); doc.text(d.label, cx, bottom + 12, { align: 'center' });
    });
    const pts = days.map((d, i) => (d.net === null ? null : [px + slot * i + slot / 2, bottom - ((d.net + 100) / 200) * ph] as [number, number]));
    doc.setDrawColor(...C.amber); doc.setLineWidth(1.8);
    for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; if (a && b) doc.line(a[0], a[1], b[0], b[1]); }
    pts.forEach((p) => { if (p) { doc.setFillColor(...C.amber); doc.circle(p[0], p[1], 2.6, 'F'); } });
    font(7.5, C.muted); doc.text('Articles', x, top - 14); doc.text('Net', x + w - 8, top - 14, { align: 'right' });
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

/** Horizontal bars: articles per outlet. */
function chartOutlets(doc: any, x: number, y: number, w: number, rows: { name: string; n: number }[]): number {
    if (!rows.length) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...C.muted); doc.text('No outlet data in this period yet.', x, y + 8); return 18; }
    const label = 150, barW = w - label - 40, max = Math.max(...rows.map((r) => r.n)), rh = 22;
    rows.forEach((r, i) => {
        const ry = y + i * rh;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...C.ink); doc.text(doc.splitTextToSize(latinOnly(r.name) ? r.name : 'Other outlet', label - 10)[0], x, ry + 11);
        const bw = Math.max(1, (r.n / max) * barW); doc.setFillColor(...C.bar); doc.rect(x + label, ry + 2, bw, 12, 'F');
        doc.setTextColor(...C.body); doc.setFontSize(8.5); doc.text(String(r.n), x + label + bw + 6, ry + 11);
    });
    return rows.length * rh;
}

/** Text in scripts the PDF fonts lack (Chinese, Tamil...) drawn by the browser into an image at 3x, wrapped to `w`. Returns the height used. */
function scriptImage(doc: any, s: string, x: number, y: number, w: number, sizePt: number, c: RGB, bold: boolean, link?: string): number {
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
