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
footer{margin-top:2.5rem;color:#94a3b8;font-size:.8rem}
</style></head><body><div class="wrap">${body}<footer>Shared from PRVAIL. This copy does not change after it was saved.</footer></div></body></html>`,
{ status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' } });

export const gone = (why) => page('Link not available', `<h1>This link is not available</h1><p class="meta">${esc(why)}</p><p class="meta">Ask the person who sent it for a new link.</p>`, 404);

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
