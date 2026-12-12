import type { Metadata } from "next"
import Link from "next/link"
import { ArrowUpRight, ChevronRight } from "lucide-react"
import { ensureAdmin } from "./actions"
import { AdminHeader } from "./components/admin-header"
import { Refresh } from "./components/refresh"
import { adminGroups, adminHref, adminSection, tools } from "./navigation"
import { getWorkQueues } from "./work-queues"

export const metadata: Metadata = { title: "Admin dashboard - CereBro" }

export default async function AdminDashboardPage() {
  const { isBotAdmin, permissions } = await ensureAdmin()
  const access = { isBotAdmin, permissions }
  const queues = await getWorkQueues(access)
  return (
    <div className="space-y-7">
      <AdminHeader id="dashboard"><Refresh live /></AdminHeader>
      {queues.length === 0 ? (
        <p className="text-sm text-slate-400">This account has no assigned tools. Contact a bot admin to request access.</p>
      ) : (
        <section aria-labelledby="queues">
          <h2 id="queues" className="mb-3 text-base font-semibold">Work queues</h2>
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr))] 2xl:grid-cols-4">
            {queues.map(({ id, label, href, count }) => {
              const Icon = tools[id].icon
              return (
                <Link key={href} href={href} prefetch={false}
                  className="group flex flex-col gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-cyan-300/50 hover:bg-slate-900">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-slate-300">
                    <Icon className={`size-4 ${adminSection(id).color}`} />{label}
                  </div>
                  <div className="flex items-center justify-between">
                    {count === null ? <span className="text-sm text-amber-300">Unavailable</span> :
                      <span className="text-3xl font-semibold tracking-tight text-white">{count.toLocaleString()}</span>}
                    <ArrowUpRight className="size-4 text-slate-500 group-hover:text-cyan-200" />
                  </div>
                </Link>
              )
            })}
          </div>
        </section>
      )}
      <div className="grid items-start gap-5 md:grid-cols-2">
        {adminGroups(access).map(({ label, ids, color }) => {
          const links = ids.filter(id => id !== "dashboard")
          if (!links.length) return null
          return (
            <section key={label} className="min-w-0">
              <h2 className="mb-2 text-sm font-semibold text-slate-200">{label}</h2>
              <div className="divide-y overflow-hidden rounded-xl border bg-card">
                {links.map(id => {
                  const tool = tools[id]
                  return (
                    <Link key={id} href={adminHref(id)} prefetch={false} className="group flex items-center gap-3 px-4 py-3 hover:bg-muted">
                      <tool.icon className={`size-4 shrink-0 ${color}`} />
                      <div className="flex-1 text-sm font-medium group-hover:text-white">{tool.title}
                        <div className="mt-0.5 text-xs font-normal leading-5 text-muted-foreground">{tool.description}</div>
                      </div>
                      <ChevronRight className="size-4 text-slate-500 group-hover:text-cyan-200" />
                    </Link>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
