// The words on a risk flag, in one place, so the feed, Today and the Risk summary all say the same thing.
// A flag is an AI suggestion for a person to check. Nothing is hidden or reported because of one.

export const RISK_LABELS: { [k: string]: string } = { scam: 'Scam', impersonation: 'Impersonation', hate_racial: 'Racial / religious hate', other_harmful: 'Other harmful' };

/** Long sentence for the tooltip, where there is room for it. */
export const RISK_TOOLTIP = 'An AI suggestion for a person to review. Nothing has been hidden or reported.';

/** The words on the badge: the category, how sure the AI is, and the advisory. */
export const riskFlagText = (risk: string, conf: number) => `${RISK_LABELS[risk] || risk} (${Number(conf)}%) — AI suggestion, check before acting`;
