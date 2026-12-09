// Runs the labelled claims against a LIVE deployment and prints accuracy. Uses real AI calls, so it uses your plan quota.
//   PRVAIL_URL=https://prvail.my PRVAIL_COOKIE="session=..." node eval/run.mjs
// Get the cookie from your browser (DevTools, Application, Cookies, value of "session") after signing in as a test account on a plan with enough quota.
//   node eval/run.mjs --dry-run        validates the case set and prints the plan without touching the network or spending quota.
// Exits 1 if any dangerous mistake occurred or accuracy is below the gate, so it can guard a release.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { score, passes, validateCases } from './score.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const { cases } = JSON.parse(fs.readFileSync(path.join(dir, 'claims.json'), 'utf8'));

const ci = (c) => (c ? ` [95% CI ${c.low}-${c.high}]` : '');

if (process.argv.includes('--dry-run')) {
    const errs = validateCases(cases);
    if (errs.length) { console.error('Case set is invalid:\n  ' + errs.join('\n  ')); process.exit(1); }
    const tune = cases.filter((c) => (c.split || 'tune') === 'tune').length;
    const report = cases.filter((c) => c.split === 'report').length;
    const langs = [...new Set(cases.map((c) => c.lang))].sort().join(', ');
    console.log(`Dry run: ${cases.length} cases (${tune} tune, ${report} report), languages ${langs}. No network, no quota.`);
    console.log(report ? 'Held-out report cases present: their figure is the only one that may be quoted.' : 'No held-out report cases yet: any percentage from this set is a tuning figure, not a publishable one.');
    process.exit(0);
}

const base = (process.env.PRVAIL_URL || '').replace(/\/$/, '');
const cookie = process.env.PRVAIL_COOKIE || '';
if (!base || !cookie) { console.error('Set PRVAIL_URL and PRVAIL_COOKIE (see the comment at the top of eval/run.mjs), or use --dry-run.'); process.exit(2); }

const invalid = validateCases(cases);
if (invalid.length) { console.error('Case set is invalid:\n  ' + invalid.join('\n  ')); process.exit(1); }

const results = [];
for (const c of cases) {
    let verdict = null, error = null;
    try {
        const res = await fetch(base + '/api/claim', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', Cookie: cookie }, body: JSON.stringify({ claim: c.claim }) });
        const text = await res.text();
        let d; try { d = JSON.parse(text); } catch { throw new Error(`HTTP ${res.status}, not JSON`); }
        if (res.status === 402 || res.status === 429) { console.error(`Stopped: ${d.error}`); break; }
        verdict = d.verdict ?? null; error = d.error || null;
    } catch (e) { error = e.message; }
    results.push({ id: c.id, verdict, error });
    console.log(`${c.id.padEnd(18)} ${String(verdict).padEnd(13)} expected ${c.acceptable.join('/')}${error ? '  (' + error + ')' : ''}`);
    await new Promise((r) => setTimeout(r, 1500)); // stay well inside the burst limits
}

const s = score(cases, results);
console.log(`\nAcceptable: ${s.acceptablePct}%${ci(s.acceptableCi)}  |  answered ${s.answered}/${s.total}  |  false claims called Supported: ${s.falseSupportedPct ?? 'n/a'}%${ci(s.falseSupportedCi)}  |  true claims called Contradicted: ${s.trueContradictedPct ?? 'n/a (no true cases yet)'}%${ci(s.trueContradictedCi)}`);
console.log('By language:', JSON.stringify(s.byLang));
if (s.reportTotal) {
    console.log(`Held-out report set (${s.reportTotal} cases): ${s.reportAcceptablePct}%${ci(s.reportAcceptableCi)} acceptable, ${s.reportDangerousCount} dangerous. This is the figure that may be quoted.`);
} else {
    console.log('Held-out report set: none. The figures above are tuning figures; do not quote them externally.');
}
if (s.total < 50) console.log(`Only ${s.total} cases: this shows direction, not precision. Do not quote a percentage externally until there are 50+.`);
if (s.dangerousCount) console.log('DANGEROUS:', s.rows.filter((r) => r.dangerous).map((r) => r.id).join(', '));
fs.writeFileSync(path.join(dir, 'last-run.json'), JSON.stringify({ at: new Date().toISOString(), ...s }, null, 2));
process.exit(passes(s) ? 0 : 1);
