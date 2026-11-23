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
    <section className="rounded-md border border-slate-200 bg-white px-5 py-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h3 className="text-[13px] font-semibold tracking-tight text-slate-900">This week at a glance</h3>
        <span className="text-[11px] font-medium uppercase tracking-wide text-amber-700">AI estimate</span>
      </div>
      {updatedAgo && (
        <p className="mb-3 text-[12px] text-slate-400">Updated {updatedAgo}</p>
      )}
      <ul className="space-y-2.5">
        {callouts.map((c, i) => (
          <li key={i} className="flex gap-2.5 text-[13px] leading-snug text-slate-700">
            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-slate-400" />
            <span>
              {c.text}{" "}
              <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                {c.stage}
              </span>
              {c.href && (
                <a href={c.href} className="ml-1.5 text-[12px] font-medium text-slate-600 underline-offset-2 hover:underline">
                  View sources
                </a>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
