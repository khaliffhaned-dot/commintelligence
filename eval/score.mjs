// Scores Claim Check results against labelled cases. Pure functions: no network, easy to test.

/**
 * Wilson score interval at 95%, in percent. A small case set shows direction, not precision, so every rate carries its
 * uncertainty: 16/16 acceptable is not "100% accurate", it is "100% of 16, plausibly 83-100".
 */
export function wilson(k, n, z = 1.96) {
    if (!n) return null;
    const p = k / n, d = 1 + (z * z) / n;
    const centre = (p + (z * z) / (2 * n)) / d;
    const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
    const r = (x) => Math.round(x * 1000) / 10;
    return { low: Math.max(0, r(centre - half)), high: Math.min(100, r(centre + half)) };
}

/** Structural problems with a case set, as messages. Used by the dry run so a bad set is caught before it spends quota. */
export function validateCases(cases) {
    const errs = [];
    if (!Array.isArray(cases) || !cases.length) return ['no cases'];
    const seen = new Set();
    for (const c of cases) {
        if (!c.id || seen.has(c.id)) errs.push(`${c.id || '(no id)'}: duplicate or missing id`);
        seen.add(c.id);
        if (!['false', 'true', 'unknowable'].includes(c.label)) errs.push(`${c.id}: label must be false, true or unknowable`);
        if (!c.claim || c.claim.length < 8) errs.push(`${c.id}: claim too short`);
        if (!Array.isArray(c.acceptable) || !c.acceptable.length) errs.push(`${c.id}: acceptable must list verdicts`);
        if (c.label === 'false' && c.acceptable.includes('Supported')) errs.push(`${c.id}: a false claim can never be acceptably Supported`);
        if (c.label === 'true' && c.acceptable.includes('Contradicted')) errs.push(`${c.id}: a true claim can never be acceptably Contradicted`);
        if (c.split && !['tune', 'report'].includes(c.split)) errs.push(`${c.id}: split must be tune or report`);
    }
    return errs;
}

/**
 * @param cases   [{ id, lang, label: 'false'|'true'|'unknowable', acceptable: string[], split?: 'tune'|'report' }]
 * @param results [{ id, verdict }]  verdict is what the system said (null when it produced none)
 *
 * Cases without a split count as 'tune': they are the set you iterate against. Only 'report' cases may be quoted
 * externally, so the prompt is never tuned on the same cases the number comes from.
 */
export function score(cases, results) {
    const byId = new Map(results.map((r) => [r.id, r]));
    const rows = cases.map((c) => {
        const r = byId.get(c.id);
        const verdict = r ? r.verdict : null;
        const answered = verdict !== null && verdict !== undefined;
        return {
            id: c.id, lang: c.lang, label: c.label, split: c.split || 'tune', verdict, answered,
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
    const okCount = rows.filter((r) => r.acceptable).length;
    const falseSupported = falseClaims.filter((r) => r.verdict === 'Supported').length;
    const trueContradicted = trueClaims.filter((r) => r.verdict === 'Contradicted').length;

    const report = rows.filter((r) => r.split === 'report');
    const reportOk = report.filter((r) => r.acceptable).length;
    return {
        total: rows.length,
        answered: answered.length,
        failedToAnswer: rows.length - answered.length,
        acceptablePct: pct(okCount, rows.length),
        acceptableCi: wilson(okCount, rows.length),
        dangerousCount: rows.filter((r) => r.dangerous).length,
        falseSupportedPct: pct(falseSupported, falseClaims.length), // the number buyers ask about
        falseSupportedCi: wilson(falseSupported, falseClaims.length),
        trueContradictedPct: pct(trueContradicted, trueClaims.length),
        trueContradictedCi: wilson(trueContradicted, trueClaims.length),
        trueCases: trueClaims.length,
        byLang: Object.fromEntries(Object.entries(byLang).map(([k, v]) => [k, pct(v.acceptable, v.total)])),
        // The held-out figure: the only one that may be quoted. Null until there are report cases.
        reportTotal: report.length,
        reportAcceptablePct: pct(reportOk, report.length),
        reportAcceptableCi: wilson(reportOk, report.length),
        reportDangerousCount: report.filter((r) => r.dangerous).length,
        rows,
    };
}

/** A release gate: zero dangerous mistakes, at least `minAcceptable` percent acceptable. */
export function passes(s, { minAcceptable = 85 } = {}) {
    return s.dangerousCount === 0 && s.failedToAnswer === 0 && (s.acceptablePct ?? 0) >= minAcceptable;
}
