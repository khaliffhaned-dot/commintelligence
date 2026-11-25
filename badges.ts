// Epistemic status badges. PRVAIL shows three kinds of claim and they must never look alike:
//   verified   a figure or fact that links to stored source articles
//   estimate   something an AI wrote or rated: it can be wrong, so check before acting
//   unverified a check that could not settle the question (inconclusive, not found, not checked)
// Each badge carries a mark as well as a colour, so the meaning survives colour blindness and black-and-white print.

export type EpistemicKind = 'verified' | 'estimate' | 'unverified';

export const EPISTEMIC_LABEL: Record<EpistemicKind, string> = {
    verified: 'Source-linked',
    estimate: 'AI estimate',
    unverified: 'Unverified',
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** The badge as HTML. `label` replaces the default wording, for example "Inconclusive" for an unverified result. */
export function epistemicBadge(kind: EpistemicKind, label?: string, title?: string): string {
    const text = esc(label || EPISTEMIC_LABEL[kind]);
    const hint = title ? ` title="${esc(title)}"` : '';
    return `<span class="ep-badge ep-badge--${kind}"${hint}>${text}</span>`;
}

export const verifiedBadge = (label?: string) => epistemicBadge('verified', label, 'Every figure links to the stored articles behind it.');
export const estimateBadge = (label?: string) => epistemicBadge('estimate', label, 'Written or rated by AI. It can be wrong: check the source before you act.');
export const unverifiedBadge = (label?: string) => epistemicBadge('unverified', label, 'This could not be confirmed. It is not proof either way.');
