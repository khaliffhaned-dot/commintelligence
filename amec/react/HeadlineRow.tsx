interface HeadlineRowProps {
  severity: "Crisis" | "Watch" | "Info" | "Resolved";
  headline: string;
  source: string;
  language: string;
  time: string;
  sector: string;
  sentiment: "Positive" | "Neutral" | "Negative";
  isNew?: boolean;
  isAiEstimate?: boolean;
  onAcknowledge?: () => void;
  onEscalate?: () => void;
}

const rail = {
  Crisis: "bg-red-600",
  Watch: "bg-amber-500",
  Info: "bg-blue-500",
  Resolved: "bg-emerald-500",
};

export function HeadlineRow({
  severity,
  headline,
  source,
  language,
  time,
  sector,
  sentiment,
  isNew,
  isAiEstimate,
  onAcknowledge,
  onEscalate,
}: HeadlineRowProps) {
  return (
    <div className="group relative flex border-b border-slate-100 hover:bg-slate-50">
      <div className={`w-1 ${rail[severity]}`} aria-hidden="true" />
      <div className="flex flex-1 items-start gap-3 px-4 py-3">
        {isNew && (
          <span
            className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-600"
            title="New since last visit"
            aria-label="New since last visit"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="font-medium text-slate-900">{headline}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
            <span>
              {source} · {language}
            </span>
            <span>·</span>
            <span>{time}</span>
            <span>·</span>
            <span>{sector}</span>
            <span
              className={`rounded px-1.5 py-0.5 ${
                sentiment === "Positive"
                  ? "bg-emerald-50 text-emerald-700"
                  : sentiment === "Negative"
                  ? "bg-red-50 text-red-700"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {sentiment}
              {isAiEstimate && " · AI estimate"}
            </span>
          </div>
        </div>
        <div className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            onClick={onAcknowledge}
            className="rounded border border-slate-200 px-2 py-1 text-xs hover:bg-white"
          >
            Acknowledge
          </button>
          <button
            type="button"
            onClick={onEscalate}
            className="rounded border border-slate-200 px-2 py-1 text-xs hover:bg-white"
          >
            Escalate
          </button>
        </div>
      </div>
    </div>
  );
}
