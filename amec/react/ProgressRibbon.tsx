const stages = ["Objectives", "Inputs", "Activities", "Outputs", "Outtakes", "Outcomes", "Impact"];

export function ProgressRibbon({ statuses }: { statuses: Record<string, string> }) {
  return (
    <div className="flex gap-2 overflow-x-auto py-2 text-xs">
      {stages.map((stage) => (
        <div key={stage} className="flex flex-col items-center">
          <div className="rounded-full bg-slate-100 px-3 py-1 font-medium">{stage}</div>
          <div className="mt-1 text-slate-500">{statuses[stage] || "Not started"}</div>
        </div>
      ))}
    </div>
  );
}
