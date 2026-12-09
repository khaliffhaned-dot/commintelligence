// Drafts candidate TRUE cases from the news your deployment has actually stored, so labelling is review rather than authorship.
//   PRVAIL_URL=https://prvail.my PRVAIL_COOKIE="session=..." node eval/draft-true-cases.mjs
// Writes eval/true-candidates.json. Nothing is merged into claims.json automatically: a candidate is only a case once a
// person has confirmed the story is real and stored, set the language, and removed needsReview. Candidates are marked
// split 'report' because they are unseen by the prompt; keep them out of any tuning run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = (process.env.PRVAIL_URL || '').replace(/\/$/, '');
const cookie = process.env.PRVAIL_COOKIE || '';
if (!base || !cookie) { console.error('Set PRVAIL_URL and PRVAIL_COOKIE (see eval/run.mjs).'); process.exit(2); }

const res = await fetch(base + '/api/feed?limit=80', { headers: { 'X-Requested-With': 'fetch', Cookie: cookie } });
const body = await res.json().catch(() => null);
if (!res.ok || !body || !Array.isArray(body.items)) { console.error(`Could not read the feed: HTTP ${res.status} ${body && body.error ? body.error : ''}`); process.exit(1); }

// Crude on purpose: a person confirms every language. Tamil and Chinese scripts are unambiguous; Malay is guessed from
// common function words and everything else falls to English.
const guessLang = (t) => {
    if (/[஀-௿]/.test(t)) return 'ta';
    if (/[一-鿿]/.test(t)) return 'zh';
    return /\b(dan|yang|akan|untuk|dari|tidak|kerajaan|sebuah|para|telah)\b/i.test(t) ? 'ms' : 'en';
};

const candidates = body.items
    .filter((it) => it.title && it.title.length >= 8 && it.url)
    .slice(0, 40)
    .map((it, i) => ({
        id: `t-cand-${String(i + 1).padStart(2, '0')}`,
        lang: guessLang(it.title),
        label: 'true',
        split: 'report',
        needsReview: true,
        claim: it.title,
        acceptable: ['Supported'],
        sourceUrl: it.url,
        source: it.source || null,
        publishedAt: it.publishedAt || null,
    }));

const dir = path.dirname(fileURLToPath(import.meta.url));
fs.writeFileSync(path.join(dir, 'true-candidates.json'), JSON.stringify({
    _about: 'Candidates drafted from stored headlines. Confirm each story is real and stored, fix the language, rephrase as a rumour if you wish, then delete needsReview and move the case into claims.json. Never tune the prompt on these.',
    at: new Date().toISOString(),
    candidates,
}, null, 2));
console.log(`Wrote ${candidates.length} candidates to eval/true-candidates.json. Review them before any become cases.`);
