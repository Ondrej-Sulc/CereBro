"use client";

type Props = {
  coveredMinor: number;
  targetMinor: number;
  previewMinor?: number;
};

const previewStripes = {
  backgroundImage: "repeating-linear-gradient(-45deg, #fde68a 0 3px, #a16207 3px 6px)",
};

function euros(minor: number) {
  return (minor / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: minor % 100 ? 2 : 0,
  });
}

export function FundingBar({ coveredMinor, targetMinor, previewMinor = 0 }: Props) {
  if (targetMinor <= 0) return null;

  const preview = Math.max(0, previewMinor);
  const projected = coveredMinor + preview;
  const goals = Math.floor(coveredMinor / targetMinor);
  const percent = (minor: number) => Math.floor((minor * 100) / targetMinor);
  const coveredPct = percent(coveredMinor);

  // Keep the entire selection visible past the goal and mark where costs are covered.
  const scale = Math.max(targetMinor, projected);
  const width = (minor: number) => `${(minor / scale) * 100}%`;

  return (
    <section className="grid w-full gap-2 tabular-nums">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <h2 className="font-semibold text-slate-100">Monthly running costs</h2>
        <p className="text-slate-400">
          <span className="font-semibold text-white">{euros(coveredMinor)}</span> of {euros(targetMinor)}
          <span className="ml-3 font-semibold text-cyan-300">{coveredPct}%</span>
        </p>
      </div>
      <div
        role="progressbar"
        aria-label="Monthly running costs covered"
        aria-valuenow={Math.min(coveredPct, 100)}
        aria-valuetext={`${euros(coveredMinor)} of ${euros(targetMinor)} (${coveredPct}%)`}
        className="relative flex h-2 overflow-hidden rounded-full bg-slate-800"
      >
        <div className="bg-cyan-400" style={{ width: width(coveredMinor) }} />
        {preview > 0 && <div style={{ ...previewStripes, width: width(preview) }} />}
        {projected > targetMinor && (
          <div className="absolute inset-y-0 w-0.5 bg-slate-950" style={{ left: width(targetMinor) }} />
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-slate-400">
        <p>
          {goals === 0
            ? `${euros(targetMinor - coveredMinor)} left this month`
            : goals === 1
              ? "Monthly costs covered. Thank you!"
              : `Monthly goal reached ${goals} times. Thank you!`}
        </p>
        <p aria-live="polite" className="flex items-center gap-1.5 text-amber-200">
          {preview > 0 && (
            <>
              <span aria-hidden="true" className="h-2 w-4 rounded-full" style={previewStripes} />
              With your {euros(preview)}, coverage would reach {percent(projected)}%
            </>
          )}
        </p>
      </div>
    </section>
  );
}
