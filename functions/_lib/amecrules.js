// AMEC Barcelona Principles V4.0, Principle 5: advertising value equivalents (AVEs) and their aliases are invalid measures.
// Long names are matched in any case; the short codes only as written in capitals (ACE, ASR, EAV, EMV, EVR, MAV, PRV, AVE), so "pace" or "save" never trips it.
const AVE_PHRASES = /advertising value equivalen(?:t|ce|cy)|advertising cost equivalent|advertising space rate|equivalent advertising value|earned media value|editorial value rate|media advertising value|\bpr value\b|\bad value equivalent/i;
const AVE_CODES = /\b(?:AVEs?|ACE|ASR|EAV|EMV|EVR|MAV|PRV)\b/;

/** The AVE term found in the text, or null. */
export function aveTerm(text) {
    const s = String(text || '');
    return (s.match(AVE_PHRASES) || s.match(AVE_CODES) || [null])[0];
}

/** The refusal message, in plain words, when a name uses an AVE term. */
export const aveMessage = (term) => `“${term}” is an advertising value equivalent or one of its other names. The Barcelona Principles (Principle 5) call these invalid measures, so they are not recorded here. Measure the outcome or impact instead, such as awareness, attitude, behaviour or a business result.`;
