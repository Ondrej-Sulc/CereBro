"use client"

import { useEffect, useState, type ComponentProps } from "react"
import type { PrestigeCurveChart } from "./prestige-curve-chart"

type ChartProps = ComponentProps<typeof PrestigeCurveChart>

export function PrestigeChartError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex h-[250px] flex-col items-center justify-center gap-3 text-sm">
      <p role="alert">Could not load the prestige chart.</p>
      <button type="button" className="rounded border border-white/30 px-3 py-2 hover:bg-white/10" onClick={onRetry}>
        Try again
      </button>
    </div>
  )
}

// Start the chunk alongside the roster request. A rejected import must be retryable
// without throwing through the page or losing the selected build.
export function DeferredPrestigeCurveChart({ data, ...props }: Omit<ChartProps, "data"> & { data: ChartProps["data"] | null }) {
  const [Chart, setChart] = useState<typeof PrestigeCurveChart | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (failed) return
    let active = true
    import("./prestige-curve-chart").then(
      module => { if (active) setChart(() => module.PrestigeCurveChart) },
      () => { if (active) setFailed(true) },
    )
    return () => { active = false }
  }, [failed])

  if (failed) return <PrestigeChartError onRetry={() => setFailed(false)} />
  if (!Chart || !data) {
    return <div role="status" className="flex h-[250px] items-center justify-center text-sm text-slate-400">Loading prestige chart…</div>
  }
  return <Chart data={data} {...props} />
}
