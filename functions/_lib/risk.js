// Risk flags for ONSA / fitnah / scam monitoring. A flag is a prompt for a person to look, never an action: nothing is hidden,
// deleted or reported automatically, and a missing flag (NULL) means "not assessed", not "safe".
export const RISKS = ['none', 'scam', 'impersonation', 'hate_racial', 'other_harmful'];
export const RISK_LABELS = { scam: 'Scam', impersonation: 'Impersonation', hate_racial: 'Racial / religious hate', other_harmful: 'Other harmful' };
export const DEFAULT_MIN_CONF = 60;

/** Model output -> { risk, conf }. Anything unrecognised is 'none'. A flag without a usable confidence counts as 0, so it stays hidden. */
export function normalizeRisk(r) {
    const risk = r && RISKS.includes(r.risk) ? r.risk : 'none';
    if (risk === 'none') return { risk, conf: 0 };
    const c = Number(r.risk_confidence);
    const conf = Number.isFinite(c) ? Math.round(Math.min(Math.max(c <= 1 ? c * 100 : c, 0), 100)) : 0;
    return { risk, conf };
}

/** SQL fragment + args that keep only flags at or above the organisation's threshold. */
export const flaggedWhere = (minConf, alias = '') => ({
    sql: `${alias}risk IS NOT NULL AND ${alias}risk != 'none' AND ${alias}risk_conf >= ?`, args: [minConf],
});

export const clampConf = (v) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n >= 1 && n <= 100 ? n : null;
};
