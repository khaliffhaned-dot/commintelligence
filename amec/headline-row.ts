// Headline row redesigned as Alert Inbox format
// Severity rail, New marker, hover actions, AI estimate label

export type Severity = "Crisis" | "Watch" | "Info" | "Resolved";
export type Sentiment = "Positive" | "Neutral" | "Negative";

export interface HeadlineRowData {
  severity: Severity;
  headline: string;
  source: string;
  language: string;
  time: string;
  sector: string;
  sentiment: Sentiment;
  isNew?: boolean;
  isAiEstimate?: boolean;
}

export function renderHeadlineRow(
  container: HTMLElement,
  data: HeadlineRowData,
  actions?: { onAcknowledge?: () => void; onEscalate?: () => void }
): void {
  container.className = "amec-headline-row";
  container.innerHTML = `
    <div class="amec-headline-row__rail amec-headline-row__rail--${data.severity.toLowerCase()}" aria-hidden="true"></div>
    <div class="amec-headline-row__content">
      ${data.isNew ? '<span class="amec-headline-row__new" title="New since last visit" aria-label="New since last visit"></span>' : ""}
      <div class="amec-headline-row__main">
        <div class="amec-headline-row__headline">${data.headline}</div>
        <div class="amec-headline-row__meta">
          <span>${data.source} · ${data.language}</span>
          <span>·</span>
          <span>${data.time}</span>
          <span>·</span>
          <span>${data.sector}</span>
          <span class="amec-sentiment amec-sentiment--${data.sentiment.toLowerCase()}">
            ${data.sentiment}${data.isAiEstimate ? " · AI estimate" : ""}
          </span>
        </div>
      </div>
      <div class="amec-headline-row__actions">
        <button type="button" class="amec-action" data-action="ack">Acknowledge</button>
        <button type="button" class="amec-action" data-action="esc">Escalate</button>
      </div>
    </div>
  `;

  if (actions?.onAcknowledge) {
    container.querySelector('[data-action="ack"]')?.addEventListener("click", actions.onAcknowledge);
  }
  if (actions?.onEscalate) {
    container.querySelector('[data-action="esc"]')?.addEventListener("click", actions.onEscalate);
  }
}
