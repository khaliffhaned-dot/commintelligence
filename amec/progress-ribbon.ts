// AMEC Progress Ribbon
// Shows the seven IEF stages with status: Set up | Tracking | Ready to report | Not started

export type StageStatus = "Set up" | "Tracking" | "Ready to report" | "Not started";

export const IEF_STAGES = [
  "Objectives",
  "Inputs",
  "Activities",
  "Outputs",
  "Outtakes",
  "Outcomes",
  "Impact",
] as const;

export type IEFStage = typeof IEF_STAGES[number];

export function renderProgressRibbon(
  container: HTMLElement,
  statuses: Partial<Record<IEFStage, StageStatus>> = {}
): void {
  container.innerHTML = "";
  container.className = "amec-ribbon";
  container.setAttribute("role", "navigation");
  container.setAttribute("aria-label", "AMEC campaign progress");

  IEF_STAGES.forEach((stage) => {
    const status = statuses[stage] ?? "Not started";
    const item = document.createElement("div");
    item.className = "amec-ribbon__item";
    item.innerHTML = `
      <div class="amec-ribbon__stage">${stage}</div>
      <div class="amec-ribbon__status">${status}</div>
    `;
    container.appendChild(item);
  });
}
