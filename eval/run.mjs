// Runs the labelled claims against a LIVE deployment and prints accuracy. Uses real AI calls, so it uses your plan quota.
//   PRVAIL_URL=https://peranti.app PRVAIL_COOKIE="session=..." node eval/run.mjs
// Get the cookie from your browser (DevTools, Application, Cookies, value of "session") after signing in as a test account on a plan with enough quota.
// Exits 1 if any dangerous mistake occurred or accuracy is below the gate, so it can guard a release.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { score, passes } from './score.mjs';

const base = (process.env.PRVAIL_URL || '').replace(/\/$/, '');
const cookie = process.env.PRVAIL_COOKIE || '';
if (!base || !cookie) { console.error('Set PRVAIL_URL and PRVAIL_COOKIE (see the comment at the top of eval/run.mjs).'); process.exit(2); }

const dir = path.dirname(fileURLToPath(import.meta.url));
const { cases } = JSON.parse(fs.readFileSync(path.join(dir, 'claims.json'), 'utf8'));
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
console.log(`\nAcceptable: ${s.acceptablePct}%  |  answered ${s.answered}/${s.total}  |  false claims called Supported: ${s.falseSupportedPct ?? 'n/a'}%  |  true claims called Contradicted: ${s.trueContradictedPct ?? 'n/a (no true cases yet)'}%`);
console.log('By language:', JSON.stringify(s.byLang));
if (s.dangerousCount) console.log('DANGEROUS:', s.rows.filter((r) => r.dangerous).map((r) => r.id).join(', '));
fs.writeFileSync(path.join(dir, 'last-run.json'), JSON.stringify({ at: new Date().toISOString(), ...s }, null, 2));
process.exit(passes(s) ? 0 : 1);
