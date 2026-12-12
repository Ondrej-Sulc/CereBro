import { redirect } from "next/navigation"
import { ensureAdmin } from "../actions"
import { canAccess } from "../navigation"
import { auditWhere } from "./filters"
import { reportPage, type ReportParams } from "../components/report-params"
import { prisma } from "@/lib/prisma"
import { AuditReport, pageSize } from "./report"

export const metadata = { title: "Audit Log - CereBro" }

export default async function AuditLog({ searchParams }: { searchParams: Promise<ReportParams> }) {
  const user = await ensureAdmin()
  if (!canAccess("audit-log", user)) redirect("/admin")
  const params = await searchParams
  const where = auditWhere(params)
  const total = await prisma.adminAuditEvent.count({ where })
  const page = reportPage(params.page, total, pageSize)
  const events = await prisma.adminAuditEvent.findMany({
    where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: pageSize, skip: (page - 1) * pageSize,
  })
  return <AuditReport events={events} params={params} total={total} page={page} />
}
