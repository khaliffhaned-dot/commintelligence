// Client report links: a read-only page of one saved, approved report, opened by a secret link.
import { esc } from './newsroom.js';

export const SHARE_DAYS = { min: 1, max: 90, default: 30 };
export const MAX_ACTIVE_SHARES = 50;

const when = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' }); };
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('en-GB') : '—');
const pct = (v) => (typeof v === 'number' && Number.isFinite(v) ? `${v}%` : '—');

const page = (title, body, status = 200) => new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>${esc(title)}</title>
<style>
:root{color-scheme:light}body{margin:0;background:#f8fafc;color:#0f172a;font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:52rem;margin:0 auto;padding:2.25rem 1rem 4rem}header{border-bottom:1px solid #e2e8f0;padding-bottom:1rem;margin-bottom:1.5rem}
h1{font-size:1.7rem;line-height:1.2;margin:0 0 .35rem}h2{font-size:1.05rem;margin:1.8rem 0 .6rem}.meta{color:#64748b;font-size:.85rem;margin:.15rem 0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(10rem,1fr));gap:.75rem}.tile{background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:.8rem .9rem}
.tile b{display:block;font-size:1.45rem}.tile span{color:#475569;font-size:.85rem}table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden}
th,td{text-align:left;padding:.5rem .7rem;border-bottom:1px solid #eef2f7;font-size:.9rem}th{background:#f1f5f9;font-weight:600}
.ok{color:#15803d}.no{color:#b91c1c}.seal{margin-top:2rem;padding:.8rem .9rem;border:1px solid #e2e8f0;border-radius:8px;background:#fff;font-size:.82rem;color:#475569;word-break:break-all}
footer{margin-top:2.5rem;color:#94a3b8;font-size:.8rem}.printbar{display:flex;gap:.5rem;margin:0 0 1.25rem}.printbar button{font:inherit;font-size:.9rem;padding:.5rem 1rem;border:1px solid #94a3b8;border-radius:8px;background:#fff;cursor:pointer}
@media print{body{background:#fff}.printbar{display:none}.wrap{max-width:none}table,.tile{break-inside:avoid}h2{break-after:avoid}}
</style></head><body><div class="wrap">${body}<footer>Shared from PRVAIL. This copy does not change after it was saved.</footer></div></body></html>`,
{ status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' } });

export const gone = (why) => page('Link not available', `<h1>This link is not available</h1><p class="meta">${esc(why)}</p><p class="meta">Ask the person who sent it for a new link.</p>`, 404);

/** A campaign report as a page. `snap` is the frozen copy saved when the link was made; `seal` is { approvedBy, approvedAt, fingerprint, intact }. */
export function renderCampaignReport(share, snap, seal) {
    const c = snap.campaign || {};
    const counts = (v) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('en-GB') : '0');
    const money = (sen) => (typeof sen === 'number' && Number.isFinite(sen) ? 'RM ' + (sen / 100).toLocaleString('en-GB', { minimumFractionDigits: sen % 100 ? 2 : 0, maximumFractionDigits: 2 }) : 'Not set');
    const ctr = c.impressions ? Math.round((c.clicks || 0) / c.impressions * 10000) / 100 : null;
    const conv = c.clicks ? Math.round((c.conversions || 0) / c.clicks * 10000) / 100 : null;
    const tiles = [
        ['People reached', c.impressions === null || c.impressions === undefined ? 'Not recorded' : counts(c.impressions)],
        ['Clicks', c.clicks === null || c.clicks === undefined ? 'Not recorded' : counts(c.clicks)],
        ['Click rate', ctr === null ? 'Not recorded' : ctr + '%'],
        ['Conversions', c.conversions === null || c.conversions === undefined ? 'Not recorded' : counts(c.conversions)],
        ['Conversion rate', conv === null ? 'Not recorded' : conv + '%'],
        ['Budget', money(c.budgetSen)],
    ].map(([k, v]) => `<div class="tile"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join('');
    const dates = [c.startsOn, c.endsOn].filter(Boolean).map((d) => when(String(d) + 'T00:00:00Z')).join(' – ');
    const tasks = (c.tasks || []).map((t) => `<tr><td>${esc(t.title)}</td><td>${esc(t.status === 'done' ? 'Done' : t.status === 'doing' ? 'In progress' : 'To do')}</td><td>${t.dueOn ? esc(when(String(t.dueOn) + 'T00:00:00Z')) : '—'}</td></tr>`).join('');
    const apps = (c.approvals || []).map((a) => `<tr><td>${esc(a.title)}</td><td class="${a.status === 'approved' ? 'ok' : a.status === 'pending' ? '' : 'no'}">${esc(a.status === 'approved' ? 'Approved' : a.status === 'pending' ? 'Waiting' : a.status === 'changes_requested' ? 'Changes requested' : a.status === 'rejected' ? 'Rejected' : 'Cancelled')}</td></tr>`).join('');
    const seen = seal.intact ? 'The saved file matches the fingerprint taken when it was approved.' : 'Warning: the saved file no longer matches its approval fingerprint.';
    return page(`${share.title} | ${c.clientName || snap.organisation || ''}`, `<header><h1>${esc(share.title)}</h1>
<p class="meta">${esc(c.clientName || snap.organisation || '')} · ${esc(c.statusLabel || '')}${dates ? ' · ' + esc(dates) : ''}</p>
<p class="meta">Saved ${esc(when(snap.savedAt))} · Approved by ${esc(seal.approvedBy)} on ${esc(when(new Date(seal.approvedAt * 1000).toISOString()))}</p></header>
<div class="printbar"><button type="button" onclick="window.print()">Print / save as PDF</button></div>
${c.goal ? `<h2>Goal</h2><p>${esc(c.goal)}</p>` : ''}
${c.channels ? `<p class="meta">Channels: ${esc(c.channels)}</p>` : ''}
${c.description ? `<p>${esc(c.description)}</p>` : ''}
<div class="grid">${tiles}</div>
${tasks ? `<h2>Tasks</h2><table><thead><tr><th>Task</th><th>Status</th><th>Due</th></tr></thead><tbody>${tasks}</tbody></table>` : ''}
${apps ? `<h2>Approvals</h2><table><thead><tr><th>Request</th><th>Status</th></tr></thead><tbody>${apps}</tbody></table>` : ''}
<div class="seal"><b class="${seal.intact ? 'ok' : 'no'}">${esc(seen)}</b><br>SHA-256 ${esc(seal.fingerprint)}</div>`);
}

/** The frozen report as a page. `snap` is the saved JSON; `seal` is { approvedBy, approvedAt, fingerprint, intact }. */
export function renderReport(share, snap, seal) {
    const r = snap.report || {};
    const out = r.outputs || {}, oc = r.outcomes || {}, mix = oc.sentimentMix || {}, imp = r.impact || {}, o = r.outreach || {};
    const scope = r.scope && r.scope.type === 'client' ? r.scope.name : snap.organisation;
    const tiles = [
        ['Articles and posts', num(out.articles)], ['Sources', num(out.sources)], ['Net sentiment', typeof oc.netSentiment === 'number' ? (oc.netSentiment > 0 ? '+' : '') + oc.netSentiment : '—'],
        ['Objectives met', `${num(imp.met)} of ${num(imp.total)}`], ['Pitches sent', num(o.sent)], ['Coverage rate', pct(o.coverageRate)],
    ].map(([k, v]) => `<div class="tile"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join('');
    const sources = (out.bySource || []).slice(0, 8).map((s) => `<tr><td>${esc(s.source || s.name)}</td><td>${num(s.n ?? s.articles)}</td></tr>`).join('');
    const objectives = (imp.objectives || []).map((x) => `<tr><td>${esc(x.name)}</td><td class="${x.status === 'Met' ? 'ok' : 'no'}">${esc(x.status || '')}</td></tr>`).join('');
    const seen = seal.intact ? 'The saved file matches the fingerprint taken when it was approved.' : 'Warning: the saved file no longer matches its approval fingerprint.';
    return page(`${share.title} | ${scope}`, `<header><h1>${esc(share.title)}</h1>
<p class="meta">${esc(scope)} · last ${num(r.days)} days · saved ${esc(when(snap.savedAt))}</p>
<p class="meta">Approved by ${esc(seal.approvedBy)} on ${esc(when(new Date(seal.approvedAt * 1000).toISOString()))}</p></header>
<div class="grid">${tiles}</div>
<h2>Sentiment</h2><div class="grid"><div class="tile"><b>${num(mix.Positive)}</b><span>Positive</span></div><div class="tile"><b>${num(mix.Neutral)}</b><span>Neutral</span></div><div class="tile"><b>${num(mix.Negative)}</b><span>Negative</span></div></div>
${sources ? `<h2>Top sources</h2><table><thead><tr><th>Source</th><th>Items</th></tr></thead><tbody>${sources}</tbody></table>` : ''}
${objectives ? `<h2>Objectives</h2><table><thead><tr><th>Objective</th><th>Status</th></tr></thead><tbody>${objectives}</tbody></table>` : ''}
<div class="seal"><b class="${seal.intact ? 'ok' : 'no'}">${esc(seen)}</b><br>SHA-256 ${esc(seal.fingerprint)}</div>`);
}
