// Metric card with AMEC stage tag and "How this is calculated" drawer

export interface MetricCardData {
  title: string;
  value: string;
  stage: string;
  sourceCount?: number;
  formula?: string;
  dateRange?: string;
  isAiEstimate?: boolean;
}

export function renderMetricCard(
  container: HTMLElement,
  data: MetricCardData,
  onHowCalculated?: () => void
): void {
  container.className = "amec-metric-card";
  container.innerHTML = `
    <div class="amec-metric-card__header">
      <span class="amec-metric-card__title">${data.title}</span>
      <span class="amec-metric-card__stage">${data.stage}</span>
    </div>
    <div class="amec-metric-card__value">${data.value}</div>
    ${data.isAiEstimate ? '<span class="amec-ai-estimate">AI estimate</span>' : ""}
    <button type="button" class="amec-metric-card__how">How this is calculated</button>
  `;

  const btn = container.querySelector(".amec-metric-card__how");
  btn?.addEventListener("click", () => {
    if (onHowCalculated) onHowCalculated();
    else showCalculationDrawer(data);
  });
}

function showCalculationDrawer(data: MetricCardData): void {
  const existing = document.getElementById("amec-calc-drawer");
  if (existing) existing.remove();

  const drawer = document.createElement("div");
  drawer.id = "amec-calc-drawer";
  drawer.className = "amec-drawer";
  drawer.innerHTML = `
    <div class="amec-drawer__header">
      <strong>How this is calculated</strong>
      <button type="button" class="amec-drawer__close">Close</button>
    </div>
    <dl class="amec-drawer__list">
      <dt>Source</dt><dd>${data.sourceCount ?? "—"} linked articles</dd>
      <dt>Formula</dt><dd>${data.formula ?? "Count of verified articles matching the rule"}</dd>
      <dt>Date range</dt><dd>${data.dateRange ?? "Last 30 days"}</dd>
      ${data.isAiEstimate ? '<dt>AI note</dt><dd>Sentiment is an AI estimate. Review the source articles.</dd>' : ""}
    </dl>
  `;
  document.body.appendChild(drawer);
  drawer.querySelector(".amec-drawer__close")?.addEventListener("click", () => drawer.remove());
}
