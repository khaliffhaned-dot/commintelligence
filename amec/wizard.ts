// IEF-Guided Campaign Setup Wizard
// Presents natural questions; maps to AMEC stages behind the scenes.

export interface WizardStep {
  id: string;
  question: string;
  helper: string;
  iefStage: string;
  required: boolean;
}

export const WIZARD_STEPS: WizardStep[] = [
  {
    id: "objectives",
    question: "What do you want to achieve with this campaign?",
    helper: "This becomes the yardstick we measure everything against.",
    iefStage: "Objectives",
    required: true,
  },
  {
    id: "inputs",
    question: "What will you put into this campaign?",
    helper: "List the people, budget, and content you will use.",
    iefStage: "Inputs + Activities",
    required: false,
  },
  {
    id: "outputs",
    question: "What will people see or hear?",
    helper: "These are the things you publish or do that audiences can encounter.",
    iefStage: "Outputs",
    required: false,
  },
  {
    id: "outtakes",
    question: "How do you want people to react?",
    helper: "This is what audiences take away — awareness, sentiment, or message recall.",
    iefStage: "Outtakes",
    required: false,
  },
  {
    id: "outcomes",
    question: "What actions do you want people to take?",
    helper: "Outcomes are behaviours or decisions, not just opinions.",
    iefStage: "Outcomes",
    required: false,
  },
  {
    id: "impact",
    question: "What longer-term change are you aiming for?",
    helper: "Impact is the broader effect on the organisation or society.",
    iefStage: "Impact",
    required: false,
  },
  {
    id: "kpi",
    question: "How will you know it worked?",
    helper: "Choose the primary success measure for this campaign.",
    iefStage: "Primary KPI",
    required: true,
  },
];

export function renderWizardStep(
  container: HTMLElement,
  step: WizardStep,
  onNext: (value: string) => void
): void {
  container.innerHTML = `
    <div class="amec-wizard-step">
      <h2>${step.question}</h2>
      <p class="amec-wizard-step__helper">${step.helper}</p>
      <textarea class="amec-wizard-step__input" rows="3" placeholder="Your answer…"></textarea>
      <div class="amec-wizard-step__meta">Maps to AMEC stage: <strong>${step.iefStage}</strong></div>
      <button type="button" class="amec-wizard-step__next">Continue</button>
    </div>
  `;
  const input = container.querySelector("textarea") as HTMLTextAreaElement;
  const btn = container.querySelector(".amec-wizard-step__next") as HTMLButtonElement;
  btn.addEventListener("click", () => {
    const value = input.value.trim();
    if (step.required && !value) {
      input.setAttribute("aria-invalid", "true");
      return;
    }
    onNext(value);
  });
}
