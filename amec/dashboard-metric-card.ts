// Clickable metric card that deep-links into a module
// AMEC stage tag + delta badge + "Open in [Module]" hover cue

export type AmecStage = "Output" | "Outtake" | "Outcome";
export type DeltaDirection = "up" | "down" | "flat";
export type ModuleName = "Monitor" | "Measure" | "Protect";

export interface DashboardMetric {
  label: string;
  value: string;
  delta?: string;
  deltaDirection?: DeltaDirection;
  stage: AmecStage;
  module: ModuleName;
}

export function renderDashboardMetricCard(
  container: HTMLElement,
  metric: DashboardMetric,
  onOpen: () => void
): void {
  const deltaClass =
    metric.deltaDirection === "up"
      ? "amec-delta--up"
      : metric.deltaDirection === "down"
      ? "amec-delta--down"
      : "amec-delta--flat";

  container.className = "amec-dash-metric amec-dash-metric--doorway";
  container.innerHTML = `
    <div class="amec-dash-metric__header">
      <span class="amec-dash-metric__label">${metric.label}</span>
      <span class="amec-dash-metric__stage">${metric.stage}</span>
    </div>
    <div class="amec-dash-metric__value-row">
      <span class="amec-dash-metric__value">${metric.value}</span>
      ${metric.delta ? `<span class="amec-delta ${deltaClass}">${metric.delta}</span>` : ""}
    </div>
    <div class="amec-dash-metric__doorway">Open in ${metric.module} →</div>
  `;
  container.addEventListener("click", onOpen);
  container.setAttribute("role", "button");
  container.setAttribute("tabindex", "0");
}
