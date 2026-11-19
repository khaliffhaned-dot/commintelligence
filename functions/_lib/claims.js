// Stored Claim Check records: save, shape for the browser, and apply a human review.
import { sha256 } from './intel.js';

export const PROMPT_VERSION = 'claim-v1';
export const VERDICTS = ['Supported', 'Contradicted', 'Mixed', 'Unverified'];

/** Saves one finished check (D1 row + immutable R2 snapshot). Returns the stored id, or null if saving failed (the result is still shown). */
export async function saveCheck(env, auth, result, model) {
    try {
        const id = crypto.randomUUID();
        const createdAt = Math.floor(Date.now() / 1000);
        const snapshot = JSON.stringify({ id, savedAt: new Date(createdAt * 1000).toISOString(), organisation: auth.org.name, ranBy: auth.user.email, model, promptVersion: PROMPT_VERSION, result }, null, 2);
        const hash = await sha256(snapshot);
        let key = null;
        if (env.REPORTS) {
            key = `${auth.org.id}/claims/${id}.json`;
            try { await env.REPORTS.put(key, snapshot, { httpMetadata: { contentType: 'application/json' }, customMetadata: { sha256: hash } }); }
            catch (e) { console.error('claim snapshot not saved', e && e.message); key = null; }
        }
        await env.DB.prepare(
            `INSERT INTO claim_checks (id, org_id, user_id, created_by, claim, verdict, confidence, risk, risk_reason, reasoning, evidence_json, spread_json,
                supporting_json, contradicting_json, corpus_articles, corpus_oldest, model, prompt_version, content_hash, snapshot_key, created_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        ).bind(id, auth.org.id, auth.user.id, auth.user.email, result.claim, result.verdict, result.confidence || null, result.risk || null, result.riskReason || null,
            result.reasoning || null, JSON.stringify(result.evidence), JSON.stringify(result.spread), JSON.stringify(result.supporting || []), JSON.stringify(result.contradicting || []),
            result.corpus ? result.corpus.articles : null, result.corpus ? result.corpus.oldest : null, model || null, PROMPT_VERSION, hash, key, createdAt).run();
        return id;
    } catch (e) {
        console.error('claim check not saved', e && e.message);
        return null;
    }
}

const parse = (s, fallback) => { try { return JSON.parse(s); } catch { return fallback; } };

/** A stored row in the same shape the live /api/claim answer uses, plus the review fields. */
export function shapeCheck(r) {
    return {
        id: r.id, claim: r.claim, verdict: r.verdict, confidence: r.confidence, risk: r.risk, riskReason: r.risk_reason, reasoning: r.reasoning,
        evidence: parse(r.evidence_json, []), spread: parse(r.spread_json, {}), supporting: parse(r.supporting_json, []), contradicting: parse(r.contradicting_json, []),
        corpus: { articles: r.corpus_articles, oldest: r.corpus_oldest },
        model: r.model, promptVersion: r.prompt_version, contentHash: r.content_hash, createdAt: r.created_at, createdBy: r.created_by,
        review: { status: r.review_status, finalVerdict: r.final_verdict, note: r.review_note, reviewedBy: r.reviewed_by, reviewedAt: r.reviewed_at },
    };
}
