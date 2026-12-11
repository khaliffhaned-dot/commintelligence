// Rules for the agency marketing campaigns screen, with no browser or network in them so they can be tested on their own.
// The campaigns table already holds the campaign and its tasks; this screen adds a goal, channels, budget and delivery numbers on top.

export const CAMPAIGN_FILTER_STATUSES: { value: string; label: string }[] = [
    { value: '', label: 'All statuses' },
    { value: 'planning', label: 'Planning' },
    { value: 'active', label: 'Active' },
    { value: 'closed', label: 'Closed' },
];

const STATUS_LABEL: Record<string, string> = { planning: 'Planning', active: 'Active', closed: 'Closed' };
export const campaignStatusLabel = (s: string | null | undefined) => STATUS_LABEL[s || ''] || 'Planning';

/** Money is stored as sen (a hundredth of a ringgit) so amounts stay whole. Show it as ringgit. */
export function formatBudget(sen: number | null | undefined): string {
    if (sen === null || sen === undefined) return '';
    return 'RM ' + (sen / 100).toLocaleString('en-MY', { minimumFractionDigits: sen % 100 ? 2 : 0, maximumFractionDigits: 2 });
}

export const formatCount = (n: number | null | undefined): string =>
    n === null || n === undefined ? '' : Number(n).toLocaleString('en-MY');

/** Click-through and conversion rates, as percentages. Null when the base number is missing or zero. */
export function campaignRates(c: { impressions?: number | null; clicks?: number | null; conversions?: number | null }): { ctr: number | null; conv: number | null } {
    const pct = (a: number | null | undefined, b: number | null | undefined) =>
        a === null || a === undefined || b === null || b === undefined || b === 0 ? null : (a / b) * 100;
    return { ctr: pct(c.clicks, c.impressions), conv: pct(c.conversions, c.clicks) };
}

export const formatRate = (r: number | null | undefined): string =>
    r === null || r === undefined ? '' : r.toFixed(2).replace(/\.?0+$/, '') + '%';

export interface CampaignDraft {
    name: string;
    description: string;
    goal: string;
    channels: string;
    clientId: string;
    status: string;
    startsOn: string;
    endsOn: string;
    budgetRinggit: string;
    impressions: string;
    clicks: string;
    conversions: string;
}

export interface FieldProblem { field: string; message: string }

/** Checks a filled-in campaign form before anything is sent. Returns the first problem, in field order, or null. */
export function validateCampaign(d: CampaignDraft): FieldProblem | null {
    if (!d.name.trim()) return { field: 'name', message: 'Enter a campaign name. Type the name, then save again.' };
    if (d.endsOn && d.startsOn && d.endsOn < d.startsOn)
        return { field: 'endsOn', message: 'The end date is before the start date. Choose an end date on or after the start date.' };
    const amount = (v: string, label: string): FieldProblem | null => {
        const s = String(v ?? '').trim();
        if (!s) return null;
        const n = Number(s.replace(/,/g, ''));
        if (!Number.isFinite(n) || n < 0) return { field: '', message: `${label}: enter 0 or a bigger number. Remove letters and symbols, then save again.` };
        return null;
    };
    for (const [key, label] of [['budgetRinggit', 'Budget'], ['impressions', 'People reached'], ['clicks', 'Clicks'], ['conversions', 'Conversions']] as const) {
        const p = amount(d[key], label);
        if (p) return { field: key, message: p.message };
    }
    const num = (v: string) => (String(v ?? '').trim() ? Number(String(v).replace(/,/g, '')) : null);
    const impr = num(d.impressions), clk = num(d.clicks), conv = num(d.conversions);
    if (impr !== null && clk !== null && clk > impr)
        return { field: 'clicks', message: 'Clicks cannot be more than people reached. Lower the clicks, or raise people reached.' };
    if (clk !== null && conv !== null && conv > clk)
        return { field: 'conversions', message: 'Conversions cannot be more than clicks. Lower the conversions, or raise clicks.' };
    return null;
}

/** Turns a saved campaign into the form values used when editing it. */
export function campaignToDraft(c: {
    name?: string | null; description?: string | null; goal?: string | null; channels?: string | null;
    clientId?: string | null; status?: string | null; startsOn?: string | null; endsOn?: string | null;
    budgetSen?: number | null; impressions?: number | null; clicks?: number | null; conversions?: number | null;
}): CampaignDraft {
    const n = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
    return {
        name: c.name || '', description: c.description || '', goal: c.goal || '', channels: c.channels || '',
        clientId: c.clientId || '', status: c.status || 'planning',
        startsOn: c.startsOn || '', endsOn: c.endsOn || '',
        budgetRinggit: c.budgetSen === null || c.budgetSen === undefined ? '' : String(c.budgetSen / 100),
        impressions: n(c.impressions), clicks: n(c.clicks), conversions: n(c.conversions),
    };
}

/** Turns filled-in form values into the API body. Empty optional numbers are sent as null so they clear. */
export function campaignBody(d: CampaignDraft): Record<string, any> {
    const num = (v: string) => { const s = String(v ?? '').trim(); return s ? Math.floor(Number(s.replace(/,/g, ''))) : null; };
    const budget = String(d.budgetRinggit ?? '').trim();
    return {
        name: d.name.trim(),
        description: d.description.trim() || null,
        goal: d.goal.trim() || null,
        channels: d.channels.trim() || null,
        clientId: d.clientId || null,
        status: d.status || 'planning',
        startsOn: d.startsOn || null,
        endsOn: d.endsOn || null,
        budgetSen: budget ? Math.round(Number(budget.replace(/,/g, '')) * 100) : null,
        impressions: num(d.impressions), clicks: num(d.clicks), conversions: num(d.conversions),
    };
}
