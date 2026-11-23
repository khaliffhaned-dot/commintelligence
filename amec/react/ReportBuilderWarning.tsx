export function ReportBuilderWarning({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed bottom-4 right-4 max-w-sm rounded-lg border border-amber-200 bg-amber-50 p-4 shadow-lg">
      <p className="text-sm font-medium text-amber-900">
        This is an Output. Outcomes measure actions taken, not coverage.
      </p>
      <p className="mt-1 text-xs text-amber-800">
        Move it to the Outputs section or choose a different metric.
      </p>
      <button onClick={onClose} className="mt-2 text-xs text-amber-700 underline">
        Dismiss
      </button>
    </div>
  );
}
