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
  Info: "bg-slate-400",
  Resolved: "bg-emerald-600",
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
    <div className="group relative flex border-b border-slate-100 last:border-0 hover:bg-slate-50/70">
      <div className={`w-0.5 ${rail[severity]}`} aria-hidden="true" />
      <div className="flex flex-1 items-start gap-3 px-4 py-3.5">
        {isNew && (
          <span
            className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-900"
            title="New since last visit"
            aria-label="New since last visit"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-medium leading-snug text-slate-900">{headline}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[12px] text-slate-500">
            <span>{source} · {language}</span>
            <span className="text-slate-300">·</span>
            <span>{time}</span>
            <span className="text-slate-300">·</span>
            <span>{sector}</span>
            <span
              className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                sentiment === "Positive"
                  ? "bg-emerald-50 text-emerald-800"
                  : sentiment === "Negative"
                  ? "bg-red-50 text-red-800"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {sentiment}
              {isAiEstimate && <span className="font-normal text-slate-500"> · AI estimate</span>}
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            onClick={onAcknowledge}
            className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[12px] font-medium text-slate-700 hover:bg-slate-50"
          >
            Acknowledge
          </button>
          <button
            type="button"
            onClick={onEscalate}
            className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[12px] font-medium text-slate-700 hover:bg-slate-50"
          >
            Escalate
          </button>
        </div>
      </div>
    </div>
  );
}
