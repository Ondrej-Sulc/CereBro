import Link from "next/link"
import { ArrowUpRight, CircleAlert, CircleCheck } from "lucide-react"
import { buildSearchParams } from "@/lib/utils"
import { tools } from "../navigation"
import { AdminHeader } from "../components/admin-header"
import { Refresh } from "../components/refresh"
import { DirectoryPagination } from "../components/directory-pagination"
import { TableFilters } from "../components/table-filters"
import { param, reportPage, type ReportParams } from "../components/report-params"
import type { scanHealth } from "./scan"

const pageSize = 20

export function HealthReport({ results, params }: {
  results: Awaited<ReturnType<typeof scanHealth>>
  params: ReportParams
}) {
  const query = param(params.query).toLowerCase()
  const area = param(params.area)
  const severity = param(params.severity)
  const failed = results.filter(result => !result.findings)
  const all = results.flatMap(({ area, findings }) => (findings ?? []).map(row => ({ ...row, area })))
  const errors = all.filter(row => row.severity === "error").length
  const rows = all.filter(row => (!area || row.area === area) && (!severity || row.severity === severity)
    && [row.title, row.detail, tools[row.area].title].some(text => text.toLowerCase().includes(query)))
    .sort((a, b) => a.severity.localeCompare(b.severity) || a.title.localeCompare(b.title) || a.detail.localeCompare(b.detail))
  const page = reportPage(params.page, rows.length, pageSize)
  return (
    <div className="space-y-5">
      <AdminHeader id="data-health"><Refresh live /></AdminHeader>
      {failed.length > 0 && <p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
        Incomplete scan. Could not check {failed.map(row => tools[row.area].title).join(", ")}. Refresh to retry.
      </p>}
      <section className="space-y-3" aria-label="Scan summary">
        <div className="flex flex-wrap items-baseline gap-4 text-sm">
          <h2 className="font-semibold">{all.length.toLocaleString()} findings</h2>
          <span className="text-rose-300">{errors} errors</span>
          <span className="text-amber-300">{all.length - errors} for review</span>
        </div>
        <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,134px),1fr))]">
          {results.map(({ area: id, findings }) => {
            const { icon: Icon, title } = tools[id]
            return <Link key={id} prefetch={false} aria-current={area === id ? "true" : undefined}
              href={"/admin/data-health" + buildSearchParams(params, { area: area === id ? undefined : id, page: undefined })}
              className={"rounded-xl border bg-card p-3 hover:border-cyan-400/60 " + (area === id ? "border-cyan-300" : "")}>
              <span className="flex items-center gap-1.5 text-xs text-slate-300"><Icon className="size-4 text-cyan-300" />{title}</span>
              <span className="mt-2 flex items-center justify-between text-xl font-semibold tabular-nums">
                {findings?.length.toLocaleString() ?? "—"}
                {findings?.length === 0 && <CircleCheck className="size-4 text-emerald-400" />}
                {findings?.some(row => row.severity === "error") && <CircleAlert className="size-4 text-rose-300" />}
              </span>
            </Link>
          })}
        </div>
        {results.some(row => row.area === "champions") && <p className="text-xs text-muted-foreground">
          Champion checks cover released playable champions. Portrait checks validate references without downloading images.
        </p>}
      </section>
      <TableFilters placeholder="Search records or issues" filters={[
        { name: "area", label: "sections", options: results.map(({ area }) => ({ value: area, label: tools[area].title })) },
        { name: "severity", label: "priorities", options: [{ value: "error", label: "Errors" }, { value: "review", label: "For review" }] },
      ]} />
      <section className="overflow-hidden rounded-xl border bg-card">
        <h2 className="border-b bg-muted/40 px-4 py-3 text-sm font-medium">{rows.length.toLocaleString()} matching findings</h2>
        <div className="divide-y">
          {rows.slice((page - 1) * pageSize, page * pageSize).map((row, i) => (
            <Link key={row.href + row.detail + i} href={row.href} prefetch={false}
              className="group grid grid-cols-[1fr_auto] items-center gap-1 px-4 py-3 text-sm hover:bg-muted md:grid-cols-[6rem_8rem_1fr_1.5fr_auto] md:gap-4">
              <span className={row.severity === "error" ? "text-xs font-medium text-rose-300" : "text-xs font-medium text-amber-300"}>
                {row.severity === "error" ? "Error" : "For review"}
              </span>
              <span className="text-xs text-muted-foreground">{tools[row.area].title}</span>
              <span className="break-words font-medium group-hover:text-cyan-200">{row.title}</span>
              <span className="col-start-1 break-words text-slate-400 md:col-auto">{row.detail}</span>
              <ArrowUpRight className="col-start-2 row-start-2 size-4 justify-self-end text-cyan-300 md:col-auto md:row-auto" />
            </Link>
          ))}
        </div>
        {!rows.length && <p className="p-8 text-center text-sm text-muted-foreground">
          {area || severity || query ? "No findings match these filters." : failed.length ? "No findings in completed checks." : "All checks passed."}
        </p>}
        <DirectoryPagination page={page} pageSize={pageSize} total={rows.length} params={params} />
      </section>
    </div>
  )
}
