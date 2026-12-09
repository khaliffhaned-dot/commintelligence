// Verify case files. The rules a case must satisfy before it can be called corroborated or disputed. Pure, so they can be tested.
export const MEDIA_TYPES = ['print_clipping', 'broadcast_clip', 'web_article', 'social_post', 'image', 'video', 'audio', 'document', 'other'];
export const LANGUAGES = ['ms', 'en', 'zh', 'ta', 'mixed', 'unknown'];
export const STATUSES = ['unverified', 'in_review', 'corroborated', 'disputed', 'inconclusive'];
export const STRENGTHS = ['unassessed', 'limited', 'moderate', 'strong'];
/** Kinds of evidence for a case (the older note/source/file/screenshot kinds are accepted too). */
export const CASE_EVIDENCE_KINDS = ['source_capture', 'independent_source', 'metadata', 'reverse_search', 'video_frame', 'transcript', 'visual_observation', 'chain_of_custody', 'file_integrity', 'ai_observation', 'other'];
export const FINAL = ['corroborated', 'disputed', 'inconclusive'];
export const MIN_NOTE = 10;

/** Can the case move to this assessment? Returns { ok: true } or { error }. A finding of corroborated or disputed needs an independent source, an assessed strength and a written conclusion. */
export function assess({ status, strength, note, independentSources }) {
    if (!STATUSES.includes(status)) return { error: 'Unknown status.' };
    if (!STRENGTHS.includes(strength)) return { error: 'Unknown evidence strength.' };
    if (!FINAL.includes(status)) return { ok: true };
    if (String(note || '').trim().length < MIN_NOTE) return { error: 'Write the conclusion: what was found and why, in a sentence or two.' };
    if (status === 'inconclusive') return { ok: true };
    if (!(independentSources > 0)) return { error: 'A case can only be called ' + status + ' once it has at least one independent source in its evidence. Add one, or mark the case inconclusive.' };
    if (strength === 'unassessed') return { error: 'Say how strong the evidence is: limited, moderate or strong.' };
    return { ok: true };
}
