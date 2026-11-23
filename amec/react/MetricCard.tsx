export function MetricCard({
  title,
  value,
  stage,
  onHowCalculated,
}: {
  title: string;
  value: string;
  stage: string;
  onHowCalculated: () => void;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-sm font-medium">{title}</span>
        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs">{stage}</span>
      </div>
      <div className="text-2xl font-semibold">{value}</div>
      <button onClick={onHowCalculated} className="mt-2 text-xs text-blue-600 hover:underline">
        How this is calculated
      </button>
    </div>
  );
}
