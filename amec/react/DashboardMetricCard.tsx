interface DashboardMetricCardProps {
  label: string;
  value: string;
  delta?: string;
  deltaDirection?: "up" | "down" | "flat";
  stage: "Output" | "Outtake" | "Outcome";
  module: "Monitor" | "Measure" | "Protect";
  onOpen: () => void;
}

export function DashboardMetricCard({
  label,
  value,
  delta,
  deltaDirection,
  stage,
  module,
  onOpen,
}: DashboardMetricCardProps) {
  const deltaStyles =
    deltaDirection === "up"
      ? "text-emerald-800 bg-emerald-50 ring-emerald-600/10"
      : deltaDirection === "down"
      ? "text-red-800 bg-red-50 ring-red-600/10"
      : "text-amber-800 bg-amber-50 ring-amber-600/10";

  return (
    <button
      type="button"
      onClick={onOpen}
      className="group relative w-full rounded-md border border-slate-200 bg-white px-5 py-4 text-left transition-all hover:border-slate-300 hover:shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400 focus:ring-offset-2"
    >
      <div className="flex items-start justify-between">
        <span className="text-[13px] font-medium tracking-tight text-slate-500">{label}</span>
        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-slate-600">
          {stage}
        </span>
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <span className="text-[28px] font-semibold leading-none tracking-tight text-slate-900">{value}</span>
        {delta && (
          <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${deltaStyles}`}>
            {delta}
          </span>
        )}
      </div>
      <div className="mt-3 text-[12px] font-medium text-slate-400 opacity-0 transition-opacity group-hover:opacity-100 group-focus:opacity-100">
        Open in {module}
      </div>
    </button>
  );
}
