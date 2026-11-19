import { json } from '../_lib/intel.js';
import { usageSummary } from '../_lib/plans.js';

// GET /api/plan -> the organisation's current plan and this month's usage against its limits.
export async function onRequestGet({ env, data }) {
    return json(await usageSummary(env, data.auth.org), 200, { 'Cache-Control': 'no-store' });
}
