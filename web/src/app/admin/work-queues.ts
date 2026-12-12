import { startOfDay, subDays } from "date-fns"
import { prisma } from "@/lib/prisma"
import { adminHref, canAccess, type AdminAccess, type ToolId } from "./navigation"

export const unlinkedPayments = {
  status: "succeeded", playerId: null, botUserId: null, discordId: null,
  anonymizedAt: null, deletedAt: null, consentRevoked: false,
} as const

export const emptyAlliances = { id: { not: "GLOBAL" }, members: { none: {} } }

type Queue = { id: ToolId; label: string; filter: string; count: () => Promise<number> }
const queues: Queue[] = [
  { id: "war-videos", label: "Pending videos", filter: "?status=UPLOADED",
    count: () => prisma.warVideo.count({ where: { status: "UPLOADED" } }) },
  { id: "duels", label: "Duel suggestions", filter: "?status=SUGGESTED",
    count: () => prisma.duel.count({ where: { status: "SUGGESTED" } }) },
  { id: "quests", label: "Draft quests", filter: "?status=DRAFT",
    count: () => prisma.questPlan.count({ where: { status: "DRAFT" } }) },
  { id: "support", label: "Unlinked payments", filter: "#unlinked",
    count: () => prisma.supportDonation.count({ where: unlinkedPayments }) },
  { id: "usage", label: "Upload issues · 7 days", filter: "?days=7#issues",
    count: () => prisma.rosterUploadEvent.count({ where: {
      createdAt: { gte: startOfDay(subDays(new Date(), 6)) }, status: { in: ["failed", "partial"] },
    } }) },
  { id: "alliances", label: "Empty alliances", filter: "?members=empty",
    count: () => prisma.alliance.count({ where: emptyAlliances }) },
  { id: "users", label: "Inactive profiles", filter: "?status=inactive",
    count: () => prisma.player.count({ where: { isActive: false } }) },
  { id: "duels", label: "Outdated duels", filter: "?status=OUTDATED",
    count: () => prisma.duel.count({ where: { status: "OUTDATED" } }) },
]

export async function getWorkQueues(access: AdminAccess) {
  return Promise.all(queues.filter(queue => canAccess(queue.id, access)).map(async queue => ({
    id: queue.id,
    label: queue.label,
    href: adminHref(queue.id) + queue.filter,
    count: await queue.count().catch(() => null),
  })))
}
