/**
 * Plan & usage panel for the account / settings area.
 * Fetches GET /api/plan and renders current plan, client count and monthly metric usage.
 * Shows an upgrade prompt when any metered item is at or above 80%.
 *
 * Usage (from index.tsx or a settings view):
 *   import { mountPlanPanel } from './plan-panel';
 *   mountPlanPanel(document.getElementById('plan-panel-root')!);
 */

export interface PlanSummary {
  plan: string;
  planName: string;
  period: string;
  trialEndsAt: number | null;
  clients: { used: number; limit: number };
  metrics: { metric: string; label: string; used: number; limit: number | null }[];
}

const bar = (used: number, limit: number | null) => {
  if (limit === null) return '<span class="muted">unlimited</span>';
  const pct = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
  const warn = pct >= 80;
  return `<div class="usage-bar" style="background:#eee;border-radius:4px;height:8px;width:140px;display:inline-block;vertical-align:middle">
    <div style="width:${pct}%;height:100%;background:${warn ? '#c45c26' : '#2a6f3f'};border-radius:4px"></div>
  </div> <span class="${warn ? 'warn' : ''}">${used} / ${limit}</span>`;
};

export function renderPlanHtml(s: PlanSummary): string {
  const trial = s.trialEndsAt ? `<p class="trial">Trial ends ${new Date(s.trialEndsAt * 1000).toLocaleDateString()}</p>` : '';
  const near = s.metrics.some(m => m.limit !== null && m.used / m.limit >= 0.8) || s.clients.used / s.clients.limit >= 0.8;
  const upgrade = near ? `<p class="upgrade"><strong>Approaching limit.</strong> Upgrade to keep using the full platform this month.</p>` : '';

  const metrics = s.metrics.map(m =>
    `<tr><td>${m.label}</td><td>${bar(m.used, m.limit)}</td></tr>`
  ).join('');

  return `
    <section class="plan-panel">
      <h3>Plan & usage <span class="muted">(${s.period})</span></h3>
      <p>Current plan: <strong>${s.planName}</strong>${trial}</p>
      <table>
        <tr><td>Clients</td><td>${bar(s.clients.used, s.clients.limit)}</td></tr>
        ${metrics}
      </table>
      ${upgrade}
      <p class="muted">Limits reset on the 1st of each month (UTC). Contact support to change plan.</p>
    </section>`;
}

export async function mountPlanPanel(el: HTMLElement): Promise<void> {
  el.innerHTML = '<p class="muted">Loading plan…</p>';
  try {
    const res = await fetch('/api/plan', { credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' } });
    if (!res.ok) {
      el.innerHTML = `<p class="error">Could not load plan (${res.status})</p>`;
      return;
    }
    const data: PlanSummary = await res.json();
    el.innerHTML = renderPlanHtml(data);
  } catch {
    el.innerHTML = '<p class="error">Could not load plan. Check your connection.</p>';
  }
}
