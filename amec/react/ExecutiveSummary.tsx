interface Callout {
  text: string;
  stage: "Output" | "Outtake" | "Outcome";
  severity?: "Info" | "Watch" | "Crisis";
  href?: string;
}

interface ExecutiveSummaryProps {
  callouts: Callout[];
  updatedAgo?: string;
}

export function ExecutiveSummary({ callouts, updatedAgo }: ExecutiveSummaryProps) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold">This week at a glance</h3>
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
          AI estimate
        </span>
      </div>
      {updatedAgo && (
        <p className="mb-2 text-xs text-slate-400">Updated {updatedAgo}</p>
      )}
      <ul className="space-y-2 text-sm">
        {callouts.map((c, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className="mt-0.5 text-slate-400">•</span>
            <span>
              {c.text}{" "}
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">
                {c.stage}
              </span>
              {c.href && (
                <a href={c.href} className="ml-1 text-xs text-blue-600 hover:underline">
                  View sources
                </a>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
