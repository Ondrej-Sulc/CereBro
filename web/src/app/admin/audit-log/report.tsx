import type { AdminAuditEvent } from "@prisma/client"
import { ChevronRight, History } from "lucide-react"
import { auditedAreas } from "@/lib/admin-audit"
import { tools } from "../navigation"
import { AdminHeader } from "../components/admin-header"
import { Refresh } from "../components/refresh"
import { DirectoryPagination } from "../components/directory-pagination"
import { TableFilters } from "../components/table-filters"
import type { ReportParams } from "../components/report-params"
import { changedFields, periods } from "./filters"

export const pageSize = 25
const actions = [
  { label: "Created", value: "create", color: "text-emerald-300" },
  { label: "Updated", value: "update", color: "text-sky-300" },
  { label: "Deleted", value: "delete", color: "text-rose-300" },
]

function display(value: unknown) {
  if (value === undefined) return "—"
  if (value === null) return "Unset"
  if (value === "") return '""'
  return typeof value === "string" ? value : JSON.stringify(value)
}

export function AuditReport({ events, params, total, page }: {
  events: AdminAuditEvent[]
  params: ReportParams
  total: number
  page: number
}) {
  return (
    <div className="space-y-5">
      <AdminHeader id="audit-log"><Refresh live={page === 1} /></AdminHeader>
      <TableFilters placeholder="Search admin, record, type or ID" filters={[
        { name: "area", label: "sections", options: auditedAreas.map(area => ({ value: area, label: tools[area].title })) },
        { name: "action", label: "actions", options: actions.map(({ label, value }) => ({ label, value })) },
        { name: "days", label: "dates", options: periods },
      ]} />
      <section className="overflow-hidden rounded-xl border bg-card">
        <h2 className="flex items-center justify-between border-b bg-muted/40 px-4 py-3 text-sm font-medium">
          <span>{total.toLocaleString()} {total === 1 ? "change" : "changes"}</span>
          <span className="text-xs text-muted-foreground">Newest first · UTC</span>
        </h2>
        <div className="divide-y">
          {events.map(event => {
            const action = actions.find(item => item.value === event.action)
            const area = auditedAreas.find(id => id === event.area)
            const fields = changedFields(event.before, event.after)
            const time = event.createdAt.toISOString()
            return <details key={event.id} className="group">
              <summary className="grid cursor-pointer list-none grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-sm hover:bg-muted md:grid-cols-[auto_10rem_1fr_6rem_2fr]">
                <ChevronRight className="row-span-2 size-4 text-slate-400 group-open:rotate-90 md:row-span-1" />
                <time dateTime={time} className="text-xs tabular-nums text-muted-foreground">{time.slice(0, 10)} {time.slice(11, 19)}</time>
                <span className="col-start-2 row-start-2 break-words text-slate-300 md:col-auto md:row-auto">{event.actorName}</span>
                <span className={"col-start-3 row-start-1 text-xs font-medium md:col-auto md:row-auto " + action?.color}>
                  {action?.label ?? event.action}{event.affectedCount > 1 && " × " + event.affectedCount}
                </span>
                <span className="col-span-2 col-start-2 break-words font-medium md:col-auto">
                  {event.targetLabel}
                  <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{area ? tools[area].title : event.area} · {event.targetType}</span>
                </span>
              </summary>
              <div className="space-y-3 border-t bg-black/20 p-4 text-xs">
                <div className="flex flex-wrap gap-x-6 gap-y-1 break-all text-muted-foreground">
                  <span>Admin ID · {event.actorId}</span><span>Record ID · {event.targetId}</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[400px] table-fixed text-left">
                    <thead className="text-slate-400"><tr><th className="w-1/4 p-2">Field</th><th>Before</th><th>After</th></tr></thead>
                    <tbody>{fields.map(field => <tr key={field.key} className="border-t align-top [overflow-wrap:anywhere]">
                      <th className="p-2 text-left font-medium">{field.key}</th>
                      <td className="whitespace-pre-wrap py-2 pr-3 text-slate-400">{display(field.before)}</td>
                      <td className="whitespace-pre-wrap py-2 text-slate-100">{display(field.after)}</td>
                    </tr>)}</tbody>
                  </table>
                </div>
              </div>
            </details>
          })}
        </div>
        {!events.length && <div className="space-y-2 p-10 text-center text-sm text-muted-foreground">
          <History className="mx-auto size-6" />
          <p>{params.area || params.query || params.action || params.days ? "No changes match these filters." : "No admin changes recorded yet."}</p>
        </div>}
        <DirectoryPagination page={page} pageSize={pageSize} total={total} params={params} />
      </section>
      <details className="text-xs leading-5 text-muted-foreground">
        <summary className="cursor-pointer font-medium text-slate-300">What gets recorded?</summary>
        <p className="mt-2">History begins when logging is enabled. It covers permission changes, alliance cleanup and transfers,
          champion edits, abilities, duel moderation, quest and encounter edits, war configuration, video moderation, funding targets and support links.</p>
        <p>Imports, some quest builder actions and changes made outside these tools are excluded. Champion ability text and media URLs use revision IDs. Payment details are omitted.</p>
      </details>
    </div>
  )
}
