// Redesigned top metric card with AMEC stage tag and delta badge
// Aligns with AMEC: Output / Outtake / Outcome clearly labelled

export type AmecStage = "Output" | "Outtake" | "Outcome";
export type DeltaDirection = "up" | "down" | "flat";

export interface DashboardMetric {
  label: string;
  value: string;
  delta?: string;
  deltaDirection?: DeltaDirection;
  stage: AmecStage;
}

export function renderDashboardMetricCard(
  container: HTMLElement,
  metric: DashboardMetric
): void {
  const deltaClass =
    metric.deltaDirection === "up"
      ? "amec-delta--up"
      : metric.deltaDirection === "down"
      ? "amec-delta--down"
      : "amec-delta--flat";

  container.className = "amec-dash-metric";
  container.innerHTML = `
    <div class="amec-dash-metric__header">
      <span class="amec-dash-metric__label">${metric.label}</span>
      <span class="amec-dash-metric__stage">${metric.stage}</span>
    </div>
    <div class="amec-dash-metric__value-row">
      <span class="amec-dash-metric__value">${metric.value}</span>
      ${metric.delta ? `<span class="amec-delta ${deltaClass}">${metric.delta}</span>` : ""}
    </div>
  `;
}
