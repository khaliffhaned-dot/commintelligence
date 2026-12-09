import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { auditAs } from '../_lib/audit.js';
import { track } from '../_lib/metrics.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { draftCampaign, cleanBrand, mergeBrand, DraftError, LANGUAGES, FORMATS, QUALITIES, MAX_VARIANTS, MAX_BRIEF } from '../lib/draft.js';
import { buildBriefFromCoverage } from '../_lib/brief-from-coverage.js';
import { isMember, now as workflowNow } from '../_lib/workflow.js';

const PER_MINUTE = 20; // drafts per person per minute
const HISTORY_LIMIT = 30;

/** The organisation's stored brand voice, or null. */
export async function loadBrandVoice(env, orgId) {
    const r = await env.DB.prepare('SELECT tone, banned_words, reading_level, examples FROM brand_voice WHERE org_id = ?').bind(orgId).first();
    if (!r) return null;
    const parse = (s) => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
    return { tone: r.tone || '', bannedWords: parse(r.banned_words), readingLevel: r.reading_level || '', examples: parse(r.examples) };
}

// POST /api/draft  { brief?, coverage?, language?, tone?, brand?, format?, variants?, quality?, holding?, external?, approverIds? }
//   coverage: { clientId, days? } or { itemIds: [...] } — builds a factual brief from recent mentions
//   holding: true or format: "holding" — calm non-committal holding statement
//   external: true — creates an approval request (requires approverIds) before the draft is treated as final
//   -> { success: true, id, drafts, language, latencyMs, briefSource?, approvalId?, note? }
// GET  /api/draft  -> this organisation's recent drafts
export async function onRequestPost({ request, env, data }) {
    try {
        return await generate({ request, env, data });
    } catch (e) {
        console.error('draft crashed', (e && e.stack) || e);
        return json({ success: false, error: 'Drafting failed unexpectedly. Please try again.' }, 500);
    }
}

async function generate({ request, env, data }) {
    let b;
    try { b = await request.json(); } catch { return json({ success: false, error: 'Send JSON: { "brief": "..." } or { "coverage": {...} }.' }, 400); }
    if (!b || typeof b !== 'object') return json({ success: false, error: 'Send JSON: { "brief": "..." } or { "coverage": {...} }.' }, 400);

    const holding = b.holding === true || b.format === 'holding';
    const external = b.external === true;

    let brief = String(b.brief ?? '').trim();
    let briefSource = null;
    if (brief.length > MAX_BRIEF) return json({ success: false, error: `Keep the brief to ${MAX_BRIEF} characters or fewer.` }, 400); // a typed brief is never cut silently; only text built from coverage is trimmed below

    // Optional: build or enrich the brief from coverage
    if (b.coverage) {
        const built = await buildBriefFromCoverage(env, data.auth, b.coverage);
        if (built.error) return json({ success: false, error: built.error }, built.status || 400);
        if (brief) {
            brief = `${brief}\n\n--- Coverage context ---\n${built.brief}`.slice(0, MAX_BRIEF);
            briefSource = 'brief+coverage';
        } else {
            brief = built.brief;
            briefSource = 'coverage';
        }
        // Auto-holding when coverage is negative/risky and no format given
        if (!b.format && !holding && (built.negativeCount >= 2 || built.riskCount >= 1)) {
            b.format = 'holding';
        }
    }

    if (!brief) return json({ success: false, error: 'Write a brief, or provide coverage so one can be built.' }, 400);
    if (brief.length > MAX_BRIEF) brief = brief.slice(0, MAX_BRIEF);

    const language = b.language === undefined || b.language === null || b.language === '' ? 'en' : String(b.language);
    if (!LANGUAGES[language]) return json({ success: false, error: `Language must be one of: ${Object.keys(LANGUAGES).join(', ')}.` }, 400);
    const quality = b.quality === undefined || b.quality === null || b.quality === '' ? 'standard' : String(b.quality);
    if (!QUALITIES.includes(quality)) return json({ success: false, error: `Quality must be one of: ${QUALITIES.join(', ')}.` }, 400);
    const format = holding ? 'holding' : (b.format === undefined || b.format === null || b.format === '' ? 'general' : String(b.format));
    if (!FORMATS[format]) return json({ success: false, error: `Format must be one of: ${Object.keys(FORMATS).join(', ')}.` }, 400);
    const variants = b.variants === undefined || b.variants === null || b.variants === '' ? (holding ? 2 : 3) : Number(b.variants);
    if (!Number.isInteger(variants) || variants < 1 || variants > MAX_VARIANTS) return json({ success: false, error: `Ask for 1 to ${MAX_VARIANTS} variants.` }, 400);

    // External drafts must name approvers up front
    let approverIds = [];
    if (external) {
        approverIds = Array.isArray(b.approverIds) ? [...new Set(b.approverIds.map(String))] : [];
        if (!approverIds.length) return json({ success: false, error: 'External drafts need at least one approverId.' }, 400);
        if (approverIds.length > 5) return json({ success: false, error: 'Up to 5 approvers.' }, 400);
        for (const u of approverIds) {
            if (!(await isMember(env, data.auth.org.id, u))) return json({ success: false, error: 'Every approver must be a member of your organisation.' }, 400);
        }
    }

    const auth = data.auth;
    const orgId = auth.org.id, userId = auth.user.id;

    if (!(await allowAttempt(env, `draft:${userId}`, PER_MINUTE, 60))) {
        return json({ success: false, error: `That is more than ${PER_MINUTE} drafts a minute. Wait a minute and try again.`, retryAfterSeconds: 60 }, 429, { 'Retry-After': '60' });
    }
    const quota = await consume(env, auth, 'draft');
    if (!quota.ok) return limitResponse(quota, 'draft');

    // The stored voice is the base; anything sent with this request replaces the matching part of it.
    const stored = await loadBrandVoice(env, orgId);
    const inline = b.brand && typeof b.brand === 'object' ? cleanBrand(b.brand) : null;
    const brand = mergeBrand(stored, inline);

    let out;
    try {
        out = await draftCampaign(env, { brief, language, tone: b.tone, brand, format, variants, quality, orgId, holding });
    } catch (e) {
        if (e instanceof DraftError) return json({ success: false, error: e.message }, e.status);
        console.error('draft failed', (e && e.message) || e);
        return json({ success: false, error: 'The drafting service could not complete that. Please try again.' }, 502);
    }

    const id = crypto.randomUUID();
    const now = Math.floor(Date.now() / 1000);
    let approvalId = null;

    // External: create an approval request with the first variant as the body
    if (external && out.variants.length) {
        const first = out.variants[0];
        const title = (first.headline || 'External draft').slice(0, 200);
        const bodyText = [first.body, first.cta].filter(Boolean).join('\n\n').slice(0, 4000);
        approvalId = crypto.randomUUID();
        const t = workflowNow();
        try {
            await env.DB.batch([
                env.DB.prepare('INSERT INTO approvals (id, org_id, title, body, status, requested_by, created_at) VALUES (?,?,?,?,?,?,?)')
                    .bind(approvalId, orgId, title, bodyText, 'pending', userId, t),
                ...approverIds.map((u, i) => env.DB.prepare('INSERT INTO approval_steps (id, org_id, approval_id, step_order, approver_id) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(), orgId, approvalId, i + 1, u)),
            ]);
        } catch (e) {
            console.error('approval for external draft failed', e && e.message);
            approvalId = null; // draft still succeeds; approval is best-effort
        }
    }

    try {
        await env.DB.prepare('INSERT INTO draft_history (id, org_id, user_id, brief, language, quality, model, variants, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
            .bind(id, orgId, userId, brief.slice(0, MAX_BRIEF), language, quality, out.model, JSON.stringify(out.variants), now).run();
    } catch (e) {
        console.error('draft history not saved', e && e.message);
    }
    track(env, 'draft', [out.model, language, quality, format], [out.latencyMs, out.variants.length], orgId);
    await auditAs(env, data, request, 'draft.generate', language, `${out.variants.length} variants, ${quality}, ${format}${holding ? ', holding' : ''}${external ? ', external' : ''}${briefSource ? ', from ' + briefSource : ''}`);

    const note = out.filtered ? `${out.filtered} variant${out.filtered === 1 ? ' was' : 's were'} left out because ${out.filtered === 1 ? 'it uses' : 'they use'} a word your brand voice bans.`
        : !out.parsed ? 'The draft could not be split into a headline, body and call to action, so it is shown as written.' : undefined;

    return json({
        success: true,
        id,
        drafts: out.variants,
        language: out.language,
        latencyMs: out.latencyMs,
        ...(briefSource ? { briefSource } : {}),
        ...(approvalId ? { approvalId, approvalStatus: 'pending' } : {}),
        ...(note ? { note } : {}),
    }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestGet({ env, data }) {
    const { results } = await env.DB.prepare('SELECT id, brief, language, quality, variants, created_at AS createdAt FROM draft_history WHERE org_id = ? ORDER BY created_at DESC LIMIT ?')
        .bind(data.auth.org.id, HISTORY_LIMIT).all();
    const drafts = results.map((r) => { let v = []; try { v = JSON.parse(r.variants); } catch { /* empty */ } return { id: r.id, brief: r.brief, language: r.language, quality: r.quality, drafts: v, createdAt: r.createdAt }; });
    return json({ drafts }, 200, { 'Cache-Control': 'no-store' });
}
