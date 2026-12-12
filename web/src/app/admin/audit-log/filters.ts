import type { Prisma } from "@prisma/client"
import { param, type ReportParams } from "../components/report-params"

export const periods = [
  { label: "Past 24 hours", value: "1" },
  { label: "Past 7 days", value: "7" },
  { label: "Past 30 days", value: "30" },
  { label: "Past 90 days", value: "90" },
]

export function auditWhere(params: ReportParams, now = Date.now()): Prisma.AdminAuditEventWhereInput {
  const query = param(params.query)
  const days = periods.find(option => option.value === param(params.days))?.value
  const contains = { contains: query, mode: "insensitive" as const }
  return {
    area: param(params.area) || undefined,
    action: param(params.action) || undefined,
    createdAt: days ? { gte: new Date(now - Number(days) * 86400000) } : undefined,
    OR: query ? [
      { actorName: contains }, { actorId: contains }, { targetType: contains },
      { targetLabel: contains }, { targetId: contains },
    ] : undefined,
  }
}

export function changedFields(before: Prisma.JsonValue, after: Prisma.JsonValue) {
  const left = (before ?? {}) as Prisma.JsonObject
  const right = (after ?? {}) as Prisma.JsonObject
  return [...new Set([...Object.keys(left), ...Object.keys(right)])]
    .filter(key => JSON.stringify(left[key]) !== JSON.stringify(right[key]))
    .map(key => ({ key, before: left[key], after: right[key] }))
}
