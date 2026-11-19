// Scores Claim Check results against labelled cases. Pure functions: no network, easy to test.

/**
 * @param cases   [{ id, label: 'false'|'true'|'unknowable', acceptable: string[] }]
 * @param results [{ id, verdict }]  verdict is what the system said (null when it produced none)
 */
export function score(cases, results) {
    const byId = new Map(results.map((r) => [r.id, r]));
    const rows = cases.map((c) => {
        const r = byId.get(c.id);
        const verdict = r ? r.verdict : null;
        const answered = verdict !== null && verdict !== undefined;
        return {
            id: c.id, lang: c.lang, label: c.label, verdict, answered,
            acceptable: answered && c.acceptable.includes(verdict),
            // The two mistakes that can hurt a client: confirming something false, or denying something true.
            dangerous: answered && ((c.label === 'false' && verdict === 'Supported') || (c.label === 'true' && verdict === 'Contradicted')),
        };
    });
    const answered = rows.filter((r) => r.answered);
    const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : null);
    const byLang = {};
    for (const r of rows) {
        const l = (byLang[r.lang || 'n/a'] ??= { total: 0, acceptable: 0 });
        l.total++; if (r.acceptable) l.acceptable++;
    }
    const falseClaims = answered.filter((r) => r.label === 'false');
    const trueClaims = answered.filter((r) => r.label === 'true');
    return {
        total: rows.length,
        answered: answered.length,
        failedToAnswer: rows.length - answered.length,
        acceptablePct: pct(rows.filter((r) => r.acceptable).length, rows.length),
        dangerousCount: rows.filter((r) => r.dangerous).length,
        falseSupportedPct: pct(falseClaims.filter((r) => r.verdict === 'Supported').length, falseClaims.length), // the number buyers ask about
        trueContradictedPct: pct(trueClaims.filter((r) => r.verdict === 'Contradicted').length, trueClaims.length),
        trueCases: trueClaims.length,
        byLang: Object.fromEntries(Object.entries(byLang).map(([k, v]) => [k, pct(v.acceptable, v.total)])),
        rows,
    };
}

/** A release gate: zero dangerous mistakes, at least `minAcceptable` percent acceptable. */
export function passes(s, { minAcceptable = 85 } = {}) {
    return s.dangerousCount === 0 && s.failedToAnswer === 0 && (s.acceptablePct ?? 0) >= minAcceptable;
}
