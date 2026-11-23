// React + Tailwind reference — enable Tailwind in the project to use
interface WizardStepProps {
  question: string;
  helper: string;
  iefStage: string;
  children: React.ReactNode;
}

export function WizardStep({ question, helper, iefStage, children }: WizardStepProps) {
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h2 className="text-xl font-semibold">{question}</h2>
      <p className="text-sm text-slate-600">{helper}</p>
      <div>{children}</div>
      <div className="text-xs text-slate-400">
        Maps to AMEC stage: <span className="font-medium">{iefStage}</span>
      </div>
    </div>
  );
}
