import { json, extractJson } from '../_lib/intel.js';
import { semanticSearch, semanticAvailable } from '../_lib/semantic.js';
import { runAI } from '../_lib/airun.js';
import { track } from '../_lib/metrics.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { saveCheck } from '../_lib/claims.js';

const TEXT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const VERDICTS = ['Supported', 'Contradicted', 'Mixed', 'Unverified'];
const LEVELS = ['Low', 'Medium', 'High'];
const MIN_SCORE = 0.45;

const pick = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback);
const validIdx = (arr, n) => [...new Set((Array.isArray(arr) ? arr : []).map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < n))];

// POST /api/claim  { claim: "..." }
// Checks a claim against the news the platform has actually stored. The verdict comes only from that evidence: with none,
// the answer is "Unverified", never a guess. Spread (sources, first seen, timeline) is counted from the database, not by the model.
export async function onRequestPost(context) {
    try {
        return await checkClaim(context);
    } catch (e) {
        // Never let an unexpected error reach the browser as a non-JSON page.
        console.error('claim check crashed', e && e.stack || e);
        return json({ error: 'Claim check failed unexpectedly. Please try again.', detail: String((e && e.message) || e).slice(0, 200) }, 500);
    }
}

async function checkClaim({ request, env, data }) {
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Send JSON: { "claim": "..." }.' }, 400); }
    const claim = String((body && body.claim) || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    if (claim.length < 8) return json({ error: 'Enter a claim of at least 8 characters.' }, 400);
    if (!semanticAvailable(env)) return json({ error: 'Claim checking needs semantic search, which is not available right now.' }, 503);

    const orgId = data && data.auth ? data.auth.org.id : 'system';
    if (!(await allowAttempt(env, `claim-h:${orgId}`, 60, 3600))) return json({ error: 'Claim check limit reached (60 per hour). Try again later.' }, 429);
    const quota = await consume(env, data.auth, 'claim_check');
    if (!quota.ok) return limitResponse(quota, 'claim_check');

    const t0 = Date.now();
    let evidence;
    try {
        evidence = await semanticSearch(env, claim, 15, MIN_SCORE);
    } catch (e) {
        console.error('claim retrieval failed', e && e.message);
        return json({ error: 'Could not search stored coverage. Try again shortly.' }, 502);
    }
    const corpus = await env.DB.prepare('SELECT COUNT(*) AS total, MIN(published_at) AS oldest FROM items').first();

    // Spread: counted from the matched articles themselves.
    const times = evidence.map((e) => e.publishedAt).sort((a, b) => a - b);
    const bySource = {};
    const byDay = {};
    const tally = { Positive: 0, Neutral: 0, Negative: 0, Untagged: 0 };
    for (const e of evidence) {
        bySource[e.source || 'Unknown'] = (bySource[e.source || 'Unknown'] || 0) + 1;
        const day = new Date(e.publishedAt * 1000).toISOString().slice(0, 10);
        byDay[day] = (byDay[day] || 0) + 1;
        tally[e.sentiment && tally[e.sentiment] !== undefined ? e.sentiment : 'Untagged']++;
    }
    const spread = {
        matches: evidence.length,
        sources: Object.entries(bySource).map(([source, n]) => ({ source, n })).sort((a, b) => b.n - a.n),
        firstSeen: times[0] || null,
        lastSeen: times[times.length - 1] || null,
        timeline: Object.entries(byDay).map(([day, n]) => ({ day, n })).sort((a, b) => a.day.localeCompare(b.day)),
        sentiment: tally,
    };
    const base = { claim, spread, corpus: { articles: corpus.total, oldest: corpus.oldest }, evidence };

    if (!evidence.length) {
        track(env, 'claim_check', ['Unverified'], [0, Date.now() - t0], data && data.auth ? data.auth.org.id : 'system');
        const result = { ...base, verdict: 'Unverified', confidence: 'Low', risk: 'Low', riskReason: '', supporting: [], contradicting: [],
            reasoning: 'No stored Malaysian news coverage is related to this claim, so it cannot be confirmed or refuted from the platform\'s data.' };
        result.id = await saveCheck(env, data.auth, result, env.AI_TEXT_MODEL || TEXT_MODEL);
        return json(result, 200, { 'Cache-Control': 'no-store' });
    }

    const list = evidence.map((e, i) => `${i}. [${e.source}, ${new Date(e.publishedAt * 1000).toISOString().slice(0, 10)}] ${String(e.title).slice(0, 220)}`).join('\n');
    const prompt = `You are a careful fact-checking analyst for Malaysia. Judge the CLAIM using ONLY the numbered headlines below. Do not use outside knowledge.
The claim may be in English, Malay, Chinese, Tamil or mixed.

CLAIM: ${claim}

HEADLINES (the only evidence available; titles only, not full articles):
${list}

Rules:
- "Supported": headlines directly state or confirm the claim.
- "Contradicted": headlines directly state the opposite or debunk it.
- "Mixed": headlines both support and contradict parts of it.
- "Unverified": headlines are only on the same topic and do not confirm or refute it. This is the right answer when unsure.
- List the headline numbers that back your verdict in "supporting" or "contradicting". Never cite a number that does not exist.
- Confidence cannot be "High" because only headlines are available.
- "risk" is how damaging the claim would be to a person, organisation or public order if false and widely shared (Low, Medium, High).
Return only JSON: {"verdict":"Supported|Contradicted|Mixed|Unverified","confidence":"Low|Medium","reasoning":"2-3 plain sentences","supporting":[0],"contradicting":[1],"risk":"Low|Medium|High","riskReason":"one sentence"}`;

    let parsed;
    try {
        const out = await runAI(env, env.AI_TEXT_MODEL || TEXT_MODEL, {
            messages: [
                { role: 'system', content: 'You are a precise, conservative fact-checking analyst. Reply with one valid JSON object only.' },
                { role: 'user', content: prompt },
            ],
            max_tokens: 700,
        });
        const raw = out && out.response !== undefined ? out.response : out;
        parsed = raw && typeof raw === 'object' ? raw : extractJson(raw);
    } catch (e) {
        console.error('claim judgement failed', e && e.message);
        return json({ ...base, error: 'The evidence was found but the verdict could not be produced. Review the matching headlines below.', verdict: null }, 200, { 'Cache-Control': 'no-store' });
    }

    const n = evidence.length;
    const supporting = validIdx(parsed.supporting, n);
    const contradicting = validIdx(parsed.contradicting, n).filter((i) => !supporting.includes(i));
    let verdict = pick(parsed.verdict, VERDICTS, 'Unverified');
    // A firm verdict must point at evidence. Otherwise it is downgraded rather than trusted.
    if ((verdict === 'Supported' && !supporting.length) || (verdict === 'Contradicted' && !contradicting.length) ||
        (verdict === 'Mixed' && !(supporting.length && contradicting.length))) verdict = 'Unverified';
    const confidence = verdict === 'Unverified' ? 'Low' : pick(parsed.confidence, ['Low', 'Medium'], 'Low');

    track(env, 'claim_check', [verdict], [n, Date.now() - t0], data && data.auth ? data.auth.org.id : 'system');
    const result = {
        ...base, verdict, confidence, supporting, contradicting,
        reasoning: String(parsed.reasoning || '').slice(0, 800),
        risk: pick(parsed.risk, LEVELS, 'Low'),
        riskReason: String(parsed.riskReason || '').slice(0, 300),
    };
    result.id = await saveCheck(env, data.auth, result, env.AI_TEXT_MODEL || TEXT_MODEL);
    return json(result, 200, { 'Cache-Control': 'no-store' });
}
