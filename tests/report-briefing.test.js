import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const logoStub = "const LOGO_PNG = 'data:image/png;base64,AA=='; const LOGO_RATIO = 0.6;\n";
const code = transformSync(fs.readFileSync(new URL('../report-briefing.ts', import.meta.url), 'utf8').replace(/^import \{ LOGO_PNG, LOGO_RATIO \} from '\.\/pdf-logo';\r?\n/m, logoStub), { loader: 'ts', format: 'esm' }).code;
const { niceMax, percentParts, latinOnly, buildBriefingPdf, buildCoveragePdf, buildClaimPdf, buildImagePdf, buildClipPdf, buildResearchPdf, buildCampaignPdf } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

/** A stand-in for jsPDF that records the text drawn on each page. */
function FakePdf() {
    let page = 1; const pages = [[]];
    const doc = {
        internal: { getNumberOfPages: () => pages.length },
        addPage() { pages.push([]); page = pages.length; },
        setPage(p) { page = p; },
        addImage() {},
        text(s, x, y) { pages[page - 1].push({ s: String(s), x, y }); },
        splitTextToSize: (s, w) => { const out = []; let line = ''; for (const word of String(s).split(' ')) { const t = line ? line + ' ' + word : word; if (t.length * 5 > w && line) { out.push(line); line = word; } else line = t; } if (line) out.push(line); return out; },
        getTextWidth: (s) => String(s).length * 5,
        pages,
    };
    return new Proxy(doc, { get: (t, k) => (k in t ? t[k] : () => {}) });
}

const model = (over = {}) => ({
    org: 'Acme Comms', client: 'Example Bank', reference: 'PRV-20261126-ABCDE', generated: '26 Nov 2026, 20:25 MYT', periodLabel: '20 Nov to 26 Nov 2026',
    status: { k: 'stable', label: 'Stable' }, heroLine: 'Coverage is balanced.', glance: ['10 articles in the last 24 hours.'],
    kpis: [{ label: 'Net sentiment', value: '0', sub: 'Positive minus negative', tone: 'neutral' }],
    mix: { Positive: 2, Neutral: 6, Negative: 2 },
    days: [{ label: '25 Nov', n: 0, net: null }, { label: '26 Nov', n: 10, net: 0 }],
    sectors: [{ name: 'Banking & Finance', pos: 1, neu: 2, neg: 0, total: 3 }],
    outlets: [{ name: 'The Star', n: 4 }],
    watch: [{ title: 'Flood relief questioned', url: 'https://example.com/a', source: 'Malaysiakini', publishedAt: Math.floor(Date.now() / 1000) - 3600, sector: 'Public Services', sentiment: 'Negative' }],
    latest: [], aiSummary: '', notes: [], taggedShare: 100, ...over,
});
const allText = (doc) => doc.pages.flat().map((t) => t.s).join('\n');

test('niceMax: rounds the axis top up to a readable step and never returns zero', () => {
    assert.deepEqual(niceMax(0), niceMax(0)); assert.ok(niceMax(0).max > 0);
    for (const v of [1, 7, 10, 23, 99, 140, 1234]) { const { max, step } = niceMax(v); assert.ok(max >= v, `${max} >= ${v}`); assert.ok(step > 0 && Number.isInteger(Math.round(max / step))); }
});

test('percentParts: whole-number parts that add up to 100, and zeros stay zero', () => {
    for (const vals of [[1, 1, 1], [2, 6, 2], [7, 0, 3], [1, 2, 997]]) { const p = percentParts(vals); assert.equal(p.reduce((a, b) => a + b, 0), 100); p.forEach((x) => assert.ok(Number.isInteger(x))); }
    assert.equal(percentParts([0, 5, 0])[0], 0);
    assert.deepEqual(percentParts([0, 0, 0]), [0, 0, 0]);
});

test('latinOnly: plain text and common punctuation pass; Chinese and Tamil do not', () => {
    assert.ok(latinOnly('Banking & Finance — “quoted” • €5…'));
    assert.ok(!latinOnly('马来西亚'));
    assert.ok(!latinOnly('மலேசியா'));
});

test('buildBriefingPdf: a real report of its own, with charts, the lists, method notes and numbered pages', () => {
    const doc = buildBriefingPdf(function () { return FakePdf(); }, model());
    const text = allText(doc);
    for (const s of ['Executive Briefing', 'In brief', 'Coverage and sentiment', 'Articles and net sentiment by day', 'Sentiment mix', 'Most covered sectors', 'Who is covering it', 'Needs attention', 'Latest headlines', 'About this report', 'PRV-20261126-ABCDE', 'Flood relief questioned'])
        assert.ok(text.includes(s), `has "${s}"`);
    const n = doc.pages.length;
    assert.ok(n >= 4, 'at least four pages');
    doc.pages.forEach((p, i) => assert.ok(p.some((t) => t.s === `Page ${i + 1} of ${n}`), `page ${i + 1} is numbered`));
    assert.ok(text.includes('Positive 20%') && text.includes('Neutral 60%') && text.includes('Negative 20%'));
});

test('buildBriefingPdf: the AI summary sits on the first page, labelled as an AI estimate; without one there is no AI section', () => {
    const withAi = buildBriefingPdf(function () { return FakePdf(); }, model({ aiSummary: 'Banks drew most coverage this week.' }));
    const p1 = withAi.pages[0].map((t) => t.s).join('\n');
    assert.ok(p1.includes('This week at a glance (AI estimate)') && p1.includes('Banks drew most coverage this week.'));
    const without = buildBriefingPdf(function () { return FakePdf(); }, model());
    assert.ok(!allText(without).includes('AI estimate)'));
});

test('buildBriefingPdf: empty data gives plain messages, not broken charts', () => {
    const doc = buildBriefingPdf(function () { return FakePdf(); }, model({ mix: { Positive: 0, Neutral: 0, Negative: 0 }, days: [], sectors: [], outlets: [], watch: [] }));
    const text = allText(doc);
    for (const s of ['No tagged articles in this period yet.', 'No sector data in this period yet.', 'No outlet data in this period yet.', 'No recent headline is tagged Negative.', 'No headlines stored yet.']) assert.ok(text.includes(s), s);
});

test('the dashboard Export PDF button builds the data report, not a screenshot of the app', () => {
    const src = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    const i = src.indexOf("'dash-export-pdf'"); assert.ok(i > 0);
    const handler = src.slice(i, i + 6000);
    assert.ok(handler.includes('buildBriefingPdf('), 'uses buildBriefingPdf');
    assert.ok(!handler.slice(0, handler.indexOf('buildBriefingPdf(')).includes('handleGenericPdfExport'), 'does not capture the screen');
});

const item = (title, extra = {}) => ({ title, url: 'https://example.com/' + encodeURIComponent(title), source: 'The Star', publishedAt: Math.floor(Date.now() / 1000) - 7200, ...extra });
const coverage = (over = {}) => ({
    org: 'Acme Comms', client: 'Example Bank', reference: 'PRV-20261126-CCCCC', generated: '26 Nov 2026, 20:44 MYT', periodLabel: 'Last 30 days',
    status: { k: 'watch', label: 'Watch' }, heroLine: 'Example Bank was mentioned 5 times.',
    kpis: [{ label: 'Mentions', value: '5', sub: '5 news, 0 social' }, { label: 'Share of voice', value: '71.4%', sub: 'against named competitors' }],
    insights: [{ tone: 'good', text: 'More mentions than any competitor.' }, { tone: 'bad', text: 'Negative share rose.' }], compareLabel: 'Compared with the 30 days before',
    unit: 'day', days: Array.from({ length: 30 }, (_, i) => ({ label: `${i + 1} Nov`, n: i % 5, net: null })), mix: { Positive: 1, Neutral: 2, Negative: 2 },
    voice: [{ name: 'Example Bank', n: 5, share: 71.4, isClient: true }, { name: 'Rival', n: 2, share: 28.6, isClient: false }],
    sources: [{ name: 'The Star', n: 3 }], mentions: [item('Bank launches savings product', { sentiment: 'Positive', extra: 'News  ·  matched “bank”' })], totalMentions: 5,
    terms: [{ term: 'bank', mentions: 1, note: '' }, { term: 'BHD', mentions: 0, note: 'Not a name: a company suffix' }], notes: [], ...over,
});
const claim = (over = {}) => ({
    org: 'Acme Comms', client: 'Example Bank', reference: 'PRV-20261126-DDDDD', generated: '26 Nov 2026, 20:45 MYT', claim: 'Bank Negara has frozen all savings accounts', claimSha: 'a'.repeat(64),
    verdict: 'Contradicted', confidence: 'High', reasoning: 'Stored headlines report accounts operating normally.', error: '', corpusArticles: 1200, corpusOldest: '1 Oct 2026',
    supporting: [], contradicting: [item('Bank Negara: accounts operating as normal', { extra: 'similarity 91%' })], related: [item('Savings rates unchanged', { extra: 'similarity 60%' })],
    risk: 'High', riskReason: 'Could cause a run on deposits.',
    spread: { matches: 3, outlets: 2, firstSeen: '24 Nov 2026', days: [{ label: '24 Nov', n: 1, net: null }, { label: '25 Nov', n: 2, net: null }], sources: [{ name: 'The Star', n: 2 }, { name: 'NST', n: 1 }] }, ...over,
});

test('buildCoveragePdf: cover, what changed, mentions chart, share of voice, sources, mentions, search terms and method', () => {
    const doc = buildCoveragePdf(function () { return FakePdf(); }, coverage());
    const text = allText(doc);
    for (const s of ['Client Coverage', 'WATCH', 'What changed', 'GOOD', 'More mentions than any competitor.', 'Mentions per day', 'Sentiment mix', 'Share of voice against named competitors', '5  (71.4%)', 'Top sources', 'Mentions, newest first', 'Showing 1 of 5', 'Bank launches savings product', 'Search terms', 'Not a name: a company suffix', 'About this report', 'PRV-20261126-CCCCC'])
        assert.ok(text.includes(s), `has "${s}"`);
    const n = doc.pages.length;
    doc.pages.forEach((p, i) => assert.ok(p.some((t) => t.s === `Page ${i + 1} of ${n}`), `page ${i + 1} is numbered`));
    // 30 days of bars: the axis labels are thinned out so they do not collide
    assert.ok(doc.pages.flat().filter((t) => /^\d+ Nov$/.test(t.s)).length <= 9);
});

test('buildCoveragePdf: with no competitors there is no share-of-voice chart, and an empty period says so', () => {
    const text = allText(buildCoveragePdf(function () { return FakePdf(); }, coverage({ voice: [{ name: 'Example Bank', n: 0, share: null, isClient: true }], mentions: [], days: [], sources: [], insights: [], terms: [] })));
    assert.ok(!text.includes('Share of voice against'));
    assert.ok(text.includes('No mentions in this period.') && text.includes('No data in this period yet.') && !text.includes('What changed'));
});

test('buildClaimPdf: the claim quoted, the verdict and its evidence, spread over time and a fingerprint of the claim', () => {
    const doc = buildClaimPdf(function () { return FakePdf(); }, claim());
    const text = allText(doc);
    for (const s of ['Claim Check', 'THE CLAIM', '“Bank Negara has frozen all savings accounts”', 'VERDICT: CONTRADICTED', 'Supports the claim', 'No stored headline supports the claim.', 'Contradicts the claim', 'similarity 91%', 'Other related coverage', 'Spread in stored coverage', 'Related articles by day', 'Outlets carrying it', 'Harm if false and shared: High', 'a'.repeat(64), 'not the same as false'])
        assert.ok(text.includes(s), `has "${s}"`);
});

test('buildClaimPdf: an Unverified claim with no coverage has no spread page and still explains what Unverified means', () => {
    const doc = buildClaimPdf(function () { return FakePdf(); }, claim({ verdict: 'Unverified', confidence: 'Low', supporting: [], contradicting: [], related: [], spread: { matches: 0, outlets: 0, firstSeen: 'n/a', days: [], sources: [] } }));
    const text = allText(doc);
    assert.ok(!text.includes('Spread in stored coverage'));
    assert.ok(text.includes('VERDICT: UNVERIFIED') && text.includes('Unverified means there is no evidence either way'));
});

test('the Client Coverage and Claim Check Export PDF buttons build data reports, not screenshots', () => {
    const src = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    assert.ok(!src.includes("handleGenericPdfExport('client-coverage-view'") && !src.includes("handleGenericPdfExport('claim-results'"));
    assert.ok(src.includes('buildCoveragePdf(jspdf.jsPDF, model)') && src.includes('buildClaimPdf(jspdf.jsPDF,'));
});

test('buildImagePdf: brand-safety box, the AI description, objects in two columns, and a method page about images, not news', () => {
    const doc = buildImagePdf(function () { return FakePdf(); }, { org: 'Acme', client: 'Example Bank', reference: 'PRV-1', generated: '27 Nov 2026', image: null, imageW: 0, imageH: 0, description: 'A man speaks into a microphone.', objects: ['microphone', 'chair', 'plant'], safety: 'Neutral' });
    const text = allText(doc);
    for (const s of ['Visual Intelligence Report', 'BRAND SAFETY: NEUTRAL', 'What the image shows (AI estimate)', 'A man speaks into a microphone.', 'Identified objects and concepts', 'Microphone', 'How the analysis works', 'does not say whether an image is real or AI-made'])
        assert.ok(text.includes(s), `has "${s}"`);
    assert.ok(!text.includes('Malaysian news outlets'), 'no news-coverage method text in an image report');
    assert.ok(allText(buildImagePdf(function () { return FakePdf(); }, { org: '', client: '', reference: 'R', generated: 'G', image: null, imageW: 0, imageH: 0, description: 'x', objects: [], safety: 'High-Risk' })).includes('No objects were identified.'));
});

test('buildImagePdf: the fuller analysis is drawn when present, with severities and numbered steps', () => {
    const doc = buildImagePdf(function () { return FakePdf(); }, { org: 'Acme', client: '', reference: 'R', generated: 'G', image: null, imageW: 0, imageH: 0, description: 'x', objects: [], safety: 'High-Risk',
        reasoning: 'A party banner is visible.', text: ['VOTE NOW'], people: 'Three people at a rally.',
        riskChecks: [{ check: 'Political content', severity: 'High', details: 'Party banner in frame.' }, { check: 'Violence or harm', severity: 'None', details: 'Nothing seen.' }],
        suitableFor: ['Internal briefing'], avoidFor: ['Paid ads'], actions: ['Crop the banner out'], confidence: 'Medium', limitations: 'No caption.' });
    const text = allText(doc);
    for (const s of ['Why this brand-safety rating', 'A party banner is visible.', 'Text seen in the image', 'VOTE NOW', 'Risk checks', 'Political content', 'HIGH', 'CLEAR', 'Suitable for', 'Avoid using for', 'Recommended actions', 'STEP 1', 'Confidence and limits', 'Medium confidence.'])
        assert.ok(text.includes(s), `has "${s}"`);
});

test('every section the Image Analysis screen shows is in its PDF, including the scorecard and the risk profile chart', () => {
    const screen = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    const doc = buildImagePdf(function () { return FakePdf(); }, { org: 'A', client: '', reference: 'R', generated: 'G', image: null, imageW: 0, imageH: 0, description: 'd', objects: ['o'], safety: 'Safe',
        reasoning: 'r', text: ['t'], people: 'p', riskChecks: [{ check: 'Racial sensitivity', severity: 'Low', details: 'x' }], suitableFor: ['s'], avoidFor: ['a'], actions: ['do'], confidence: 'High', limitations: 'l' });
    const text = allText(doc);
    // screen heading -> PDF heading
    const pairs = [['AI Summary', 'What the image shows'], ['Identified Objects', 'Identified objects and concepts'], ['Text seen in the image', 'Text seen in the image'], ['Brand Safety Assessment', 'BRAND SAFETY'],
        ['Risk checks', 'Risk checks'], ['Suitable for', 'Suitable for'], ['Avoid using for', 'Avoid using for'], ['Recommended actions', 'Recommended actions'], ['Confidence and limits', 'Confidence and limits']];
    for (const [onScreen, inPdf] of pairs) { assert.ok(screen.includes(onScreen), `screen has ${onScreen}`); assert.ok(text.includes(inPdf), `pdf has ${inPdf}`); }
    for (const s of ['Risk profile', 'Highest risk found', 'Checks flagged', 'Model confidence', 'LOW']) assert.ok(text.includes(s), `pdf has ${s}`);
});

test('the Visual Intelligence Export PDF builds a data report, not a screenshot', () => {
    const src = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    assert.ok(!src.includes("handleGenericPdfExport(\n                'image-analysis-results-container'") && !/handleGenericPdfExport\(\s*'image-analysis-results-container'/.test(src));
    assert.ok(src.includes('buildImagePdf(jspdf.jsPDF,'));
});

test('page breaks: a long AI description continues on the next page instead of running into the footer, and entities are decoded', () => {
    const long = Array.from({ length: 60 }, (_, i) => `Sentence ${i + 1} describes the &#39;astro AWANI&#39; broadcast &amp; the hall in detail.`).join(' ');
    const doc = buildImagePdf(function () { return FakePdf(); }, { org: 'Acme', client: 'C', reference: 'R', generated: 'G', image: null, imageW: 0, imageH: 0, description: long,
        objects: ['Woman in white hijab holding a microphone and reading a card from her notes', 'chair', 'White ornate hall with arches and columns and lanterns', 'plant'], safety: 'Safe' });
    const PAGE_H = 841.89, BOTTOM = PAGE_H - 48;
    for (const page of doc.pages) for (const t of page) {
        if (/^(Ref |Confidential|Page \d)/.test(t.s)) continue; // the footer itself
        assert.ok(t.y <= BOTTOM + 1, `"${t.s.slice(0, 40)}" at y=${t.y} is below the bottom margin`);
    }
    const text = allText(doc);
    assert.ok(text.includes("'astro AWANI'") && text.includes('&') && !text.includes('&#39;') && !text.includes('&amp;'));
    assert.ok(text.includes('Sentence 60'), 'nothing is lost across the break');
});

test('two-column object list: a name that wraps never overlaps the next row', () => {
    const doc = buildImagePdf(function () { return FakePdf(); }, { org: '', client: '', reference: 'R', generated: 'G', image: null, imageW: 0, imageH: 0, description: 'x',
        objects: ['Woman in white hijab holding a microphone and reading a card from her notes', 'Man in white shirt', 'a', 'b'], safety: 'Neutral' });
    const ys = doc.pages.flat().filter((t) => ['Woman', 'reading', 'Man in', 'A'].some((w) => t.s.startsWith(w))).map((t) => t.y);
    const rows = doc.pages.flat().filter((t) => t.s === '•').map((t) => t.y).sort((a, b) => a - b);
    const lastWrapLine = Math.max(...doc.pages.flat().filter((t) => /notes$|card from/.test(t.s)).map((t) => t.y));
    assert.ok(rows[rows.length - 1] > lastWrapLine, 'the second row starts below the wrapped first item');
    assert.ok(ys.length);
});

const clip = (o = {}) => ({ org: 'Alpha Comms', client: 'Maybank', reference: 'PRV-1', generated: '4 December 2026', kind: 'video', source: 'Radio Hits', language: 'en', durationSec: 125, addedLabel: '3 Dec 2026',
    summary: 'The host discusses bank fees.', topics: ['Fees', 'Savings'],
    mentions: [{ time: '0:30', entity: 'Maybank', sentiment: 'Negative', confidence: '80%', via: 'speech', context: 'Maybank will raise fees' }, { time: '1:10', entity: 'Maybank', sentiment: 'Neutral', confidence: '', via: 'screen', context: 'On screen: Maybank logo' }],
    chapters: [{ time: '0:00', title: 'Opening' }], quotes: [{ time: '0:30', text: 'We will raise fees' }], talkingPoints: ['Fee changes'],
    action: 'Prepare a holding statement for Maybank on the fee change before the 6pm bulletin.', clients: ['Maybank'], transcript: [{ time: '0:00', text: 'Welcome to the show.' }], onScreen: ['On screen: Maybank logo'], ...o });

test('buildClipPdf: a written report with the next step for the client first, then summary, mentions, chapters, quotes and transcript', () => {
    const text = allText(buildClipPdf(function () { return FakePdf(); }, clip()));
    for (const s of ['Video Coverage', 'RECOMMENDED NEXT STEP FOR MAYBANK', 'Prepare a holding statement for Maybank', 'Summary', 'Chapters', 'Key quotes', 'Where your clients are named', 'On screen', 'Transcript', 'Be ready to respond to']) assert.ok(text.includes(s), `has "${s}"`);
    assert.ok(text.indexOf('Prepare a holding statement') < text.indexOf('Chapters'), 'the next step comes first');
});

test('buildClipPdf: with no client named it says so and still builds; audio is titled Audio Coverage', () => {
    const text = allText(buildClipPdf(function () { return FakePdf(); }, clip({ kind: 'audio', action: '', clients: [], mentions: [], onScreen: [], client: '' })));
    assert.ok(text.includes('Audio Coverage') && text.includes('None of your clients are named in this clip'));
});

test('the audio screen exports a written clip report, not a screenshot', () => {
    const src = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    assert.ok(src.includes('id="au-pdf"') && src.includes('buildClipPdf(jspdf.jsPDF,'));
});

test('buildClipPdf: a video with a visual analysis gets its own pages with scorecard, frames, risk profile and flags; audio and old clips are unchanged', () => {
    const base = { org: 'A', client: 'B', reference: 'R', generated: 'G', kind: 'video', source: 'TV3', language: 'en', durationSec: 60, addedLabel: '', summary: '', topics: [], mentions: [], chapters: [], quotes: [], talkingPoints: [], action: '', clients: [], transcript: [], onScreen: [] };
    const visual = { framesRead: 6, framesAnalysed: 5, brandSafety: 'High-Risk', worst: 'High', flagged: 1,
        frames: [{ t: 5, thumb: 'AAAA', description: 'A rally.', worst: 'High' }, { t: 15, description: 'A stage.', worst: 'None' }],
        riskChecks: [{ check: 'Political content', severity: 'High', details: 'Party banner.', t: 5 }, { check: 'Violence or harm', severity: 'None', details: 'Nothing seen.', t: 5 }], text: ['VOTE NOW'], logos: ['Maybank'] };
    const text = allText(buildClipPdf(function () { return FakePdf(); }, { ...base, visual }));
    for (const s of ['Visual analysis (AI estimate)', 'Highest risk found', 'Checks flagged', 'Frames read', 'Risk profile', 'What was flagged', 'Party banner.', 'Text seen on screen', 'VOTE NOW', 'Logos seen', 'Maybank']) assert.ok(text.includes(s), `has "${s}"`);
    assert.ok(!allText(buildClipPdf(function () { return FakePdf(); }, { ...base })).includes('Visual analysis'), 'no visual section without a visual');
    assert.ok(!allText(buildClipPdf(function () { return FakePdf(); }, { ...base, kind: 'audio', visual })).includes('Visual analysis'), 'audio never shows one');
});

test('buildResearchPdf: every part of the report, the cited sources and the search trail are drawn', () => {
    const report = { headline: 'The app went down [1].', summary: 'Two outlets [1][2] reported it.', confidence: 'Medium', limitations: 'Headlines only.', unsupportedDropped: 1,
        findings: [{ point: 'A regulator asked for a report', evidence: [2], confidence: 'Low', outlets: 1 }], timeline: [{ date: '2026-12-02', event: 'Outage begins', evidence: [1] }],
        voices: ['The Star leads on customers'], gaps: ['No bank statement'], nextSteps: ['Ask Maybank for a statement'] };
    const doc = buildResearchPdf(function () { return FakePdf(); }, { org: 'A', client: 'Maybank', reference: 'R', generated: 'G', question: 'What happened?', report,
        sources: [{ n: 1, title: 'Maybank app outage', source: 'The Star', publishedAt: 1764700000 }, { n: 2, title: 'BNM asks for report', source: 'The Edge', publishedAt: 1764800000 }], considered: 9,
        trail: [{ round: 1, query: 'maybank outage', archive: 5, live: 2 }, { round: 2, query: 'bank negara', archive: 1, live: 0 }], coverage: { queries: 2, rounds: 2, archive: 6, live: 3, days: 90, from: '2026-09-12', to: '2026-12-11' } });
    const text = allText(doc);
    for (const s of ['Research Report', 'THE QUESTION', 'CONFIDENCE: MEDIUM', 'Sources cited', 'Summary', 'Key findings', 'A regulator asked for a report', 'Timeline', 'Outage begins', 'Who is saying what', 'What the sources do not tell us', 'Next steps', 'STEP 1', 'Sources', 'Maybank app outage', 'How it was researched', 'maybank outage', 'How the report is checked', '1 dropped here'])
        assert.ok(text.includes(s), `has "${s}"`);
});

test('buildCampaignPdf: the verdict, scorecard, charts, plan and the honest limits are drawn', () => {
    const doc = buildCampaignPdf(function () { return FakePdf(); }, { org: 'A', client: 'Maybank', reference: 'R', generated: 'G', campaign: 'Raya push', status: 'active', from: '2026-12-01', to: '2026-12-11', previous: { from: '2026-11-20', to: '2026-11-30' },
        mentions: 12, before: 6, delta: { mentions: 100, net: 10 }, sentiment: { Positive: 7, Neutral: 3, Negative: 2 }, netSentiment: 42, beforeNet: 32,
        byDay: [{ day: '2026-12-01', n: 2 }, { day: '2026-12-02', n: 4 }], topSources: [{ source: 'The Star', n: 5 }], shareOfVoice: [{ name: 'This client', mentions: 12, share: 60, isClient: true }, { name: 'CIMB', mentions: 8, share: 40 }],
        latest: [{ title: 'Maybank Raya ad', source: 'The Star', publishedAt: 1764700000, sentiment: 'Positive' }], plan: { total: 3, byStatus: { ready: 2, posted: 1 }, byChannel: { instagram: 3 } } });
    const text = allText(doc);
    for (const s of ['Campaign Performance', 'COVERAGE ROSE', 'Mentions', 'Net sentiment', 'Planned posts', 'Share of voice against rivals', 'Content plan', 'Latest coverage', 'Maybank Raya ad', 'What this measures', 'not platform analytics'])
        assert.ok(text.includes(s), `has "${s}"`);
});
