interface DashboardMetricCardProps {
  label: string;
  value: string;
  delta?: string;
  deltaDirection?: "up" | "down" | "flat";
  stage: "Output" | "Outtake" | "Outcome";
}

export function DashboardMetricCard({
  label,
  value,
  delta,
  deltaDirection,
  stage,
}: DashboardMetricCardProps) {
  const deltaColor =
    deltaDirection === "up"
      ? "text-emerald-700 bg-emerald-50"
      : deltaDirection === "down"
      ? "text-red-700 bg-red-50"
      : "text-amber-700 bg-amber-50";

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm text-slate-500">{label}</span>
        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
          {stage}
        </span>
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-2xl font-semibold">{value}</span>
        {delta && (
          <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${deltaColor}`}>
            {delta}
          </span>
        )}
      </div>
    </div>
  );
}
