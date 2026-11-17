// Indicators: measures that cannot be read from news coverage and are entered by people, each with a dated value and a note
// saying where the number came from. They fill the AMEC Integrated Evaluation Framework stages the platform cannot measure
// itself: inputs, activities (beyond pitches), out-takes (such as survey awareness), outcomes and organisational impact.

export const STAGES = ['input', 'activity', 'outtake', 'outcome', 'impact'];
export const STAGE_LABELS = { input: 'Inputs', activity: 'Activities', outtake: 'Out-takes', outcome: 'Outcomes', impact: 'Organisational impact' };
const STALE_DAYS = 120; // a value older than this is flagged so nobody reports last year's number as current
const HISTORY = 12;

/** On track / Met / Behind for an indicator, relative to its own size (the objective rule's fixed slack suits percentages, not RM or visits). */
export function indicatorStatus(ind, value) {
    if (value === null || value === undefined || ind.target === null || ind.target === undefined || !ind.comparator) return null;
    const slack = Math.abs(ind.target) * 0.3;
    if (ind.comparator === 'atleast') return value >= ind.target ? 'Met' : value >= ind.target - slack ? 'On track' : 'Behind';
    return value <= ind.target ? 'Met' : value <= ind.target + slack ? 'On track' : 'Behind';
}

const toDays = (isoDate) => Math.floor(Date.parse(isoDate + 'T00:00:00Z') / 86400000);

/**
 * Indicators for one client (clientId) or the organisation level (clientId = null), each with its latest and previous values,
 * a short history, a status against its target, and a stale flag.
 */
export async function loadIndicators(db, orgId, clientId = null, { now = Math.floor(Date.now() / 1000) } = {}) {
    const { results: inds } = await db.prepare(
        `SELECT id, client_id AS clientId, stage, name, unit, comparator, target, created_at AS createdAt
         FROM indicators WHERE org_id = ? AND ${clientId ? 'client_id = ?' : 'client_id IS NULL'} ORDER BY created_at`,
    ).bind(...(clientId ? [orgId, clientId] : [orgId])).all();
    if (!inds.length) return [];
    const { results: values } = await db.prepare(
        `SELECT id, indicator_id AS indicatorId, value, on_date AS onDate, note FROM indicator_values
         WHERE org_id = ? AND indicator_id IN (${inds.map(() => '?').join(',')}) ORDER BY on_date DESC, created_at DESC`,
    ).bind(orgId, ...inds.map((i) => i.id)).all();
    const today = Math.floor(now / 86400);
    return inds.map((i) => {
        const vs = values.filter((v) => v.indicatorId === i.id);
        const latest = vs[0] || null, previous = vs[1] || null;
        return {
            ...i,
            latest, previous,
            change: latest && previous ? Math.round((latest.value - previous.value) * 1000) / 1000 : null,
            history: vs.slice(0, HISTORY).reverse().map((v) => ({ id: v.id, onDate: v.onDate, value: v.value, note: v.note })),
            status: indicatorStatus(i, latest ? latest.value : null),
            stale: latest ? today - toDays(latest.onDate) > STALE_DAYS : false,
        };
    });
}

/**
 * The evaluation chain: objectives -> inputs -> activities -> outputs -> out-takes -> outcomes -> impact.
 * `derived` carries what the platform measures itself ({ activities, outputs, outtakes } as item lists); `indicators` are the
 * entered ones. Every item says whether it was measured by the platform or entered by a person, so nothing is passed off as measured.
 */
export function buildChain({ objectives, indicators, derived }) {
    const fromIndicators = (stage) => indicators.filter((i) => i.stage === stage).map((i) => ({
        label: i.name, value: i.latest ? i.latest.value : null, unit: i.unit || '', source: 'entered',
        asOf: i.latest ? i.latest.onDate : null, note: i.latest ? i.latest.note : null, change: i.change,
        target: i.target, comparator: i.comparator, status: i.status, stale: i.stale, indicatorId: i.id,
    }));
    const measured = (items = []) => items.map((x) => ({ source: 'measured', ...x }));
    return [
        { key: 'objectives', title: 'Objectives', items: objectives.map((o) => ({ label: o.name, value: o.value, unit: '', source: 'measured', target: o.target, comparator: o.comparator, status: o.status, metric: o.metric, sampleSize: o.sampleSize })) },
        { key: 'inputs', title: STAGE_LABELS.input, items: fromIndicators('input') },
        { key: 'activities', title: STAGE_LABELS.activity, items: [...measured(derived.activities), ...fromIndicators('activity')] },
        { key: 'outputs', title: 'Outputs', items: measured(derived.outputs) },
        { key: 'outtakes', title: STAGE_LABELS.outtake, items: [...measured(derived.outtakes), ...fromIndicators('outtake')] },
        { key: 'outcomes', title: STAGE_LABELS.outcome, items: fromIndicators('outcome') },
        { key: 'impact', title: STAGE_LABELS.impact, items: fromIndicators('impact') },
    ];
}
