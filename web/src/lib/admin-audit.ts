import { createHash } from "node:crypto"
import type { Player, Prisma } from "@prisma/client"
import type { ToolId } from "@/app/admin/navigation"
import { prisma } from "@/lib/prisma"

type Actor = Pick<Player, "id" | "ingameName">
type RecordData = { id: string | number } & Record<string, unknown>
type Change = { before?: RecordData; after?: RecordData; count?: number }

// Only these fields can enter the history. Never serialize action arguments,
// entire player records, credentials, uploads or payment payloads.
const targets = {
  "Permissions": ["users", ["permissions", "isBotAdmin"]],
  "Ability": ["abilities", ["name", "description", "emoji", "categories"]],
  "Ability icon": ["abilities", ["name", "symbol", "abilityId", "modifier"]],
  "Ability category": ["abilities", ["name", "description"]],
  "Champion": ["champions", ["name", "slug", "shortName", "class", "releaseDate", "obtainable"]],
  "Ability text": ["champions", ["name"]],
  "Ability link": ["champions", ["championId", "abilityId", "type", "source", "effectForm", "effectDirection"]],
  "Synergy": ["champions", ["championAbilityLinkId", "championId"]],
  "Attack": ["champions", ["championId", "type", "hits"]],
  "Duel": ["duels", ["championId", "playerName", "rank", "source", "status"]],
  "Encounter": ["quests", ["questPlanId", "sequence", "difficulty", "defenderId", "routePathId", "tips", "recommendedTags", "recommendedChampions", "requiredTags"]],
  "Quest": ["quests", ["title", "status", "categoryId", "minStarLevel", "maxStarLevel", "teamLimit", "requiredClasses", "requiredTags", "creators", "bannerFit", "bannerPosition"]],
  "Season ban": ["bans", ["season", "minTier", "maxTier", "championId"]],
  "Tactic": ["tactics", ["name", "season", "minTier", "maxTier", "attackTagId", "defenseTagId"]],
  "Node allocation": ["nodes", ["warNodeId", "nodeModifierId", "minTier", "maxTier", "season", "mapType"]],
  "Alliance": ["alliances", ["name", "tag"]],
  "Alliance membership": ["alliances", ["allianceId"]],
  "Funding target": ["support", ["monthlyCostEur"]],
  "Support link": ["support", ["linked"]],
  "Uploader trust": ["war-videos", ["isTrustedUploader"]],
  "War video": ["war-videos", ["status"]],
} satisfies Record<string, [ToolId, string[]]>

export type Target = keyof typeof targets
export const auditedAreas = [...new Set(Object.values(targets).map(([area]) => area))]

function snapshot(type: Target, row?: RecordData) {
  if (!row) return undefined
  const fields: Record<string, Prisma.InputJsonValue | null> = {}
  if (type === "Ability text") fields.revision = revision(row.fullAbilities)
  if (type === "Encounter") {
    fields.videoRevision = revision(row.videoUrl)
    if (Array.isArray(row.videos)) {
      fields.videos = row.videos
        .map(item => ({ revision: revision(item.videoUrl), playerId: item.playerId }))
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    }
    if (Array.isArray(row.nodes)) fields.nodes = row.nodes.map(item => item.nodeModifierId + (item.isHighlighted ? " ★" : "")).sort()
  }
  if (type === "Quest") {
    fields.bannerRevision = revision(row.bannerUrl)
    fields.videoRevision = revision(row.videoUrl)
  }
  for (const key of targets[type][1]) {
    const value = row[key]
    if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      fields[key] = value
    } else if (value instanceof Date) {
      fields[key] = value.toISOString()
    } else if (Array.isArray(value)) {
      fields[key] = key === "hits" ? value.map(hit => hit.properties)
        : value.map(item => typeof item === "object" ? item.id : item).sort()
    }
  }
  return fields
}

function revision(value: unknown) {
  return value == null ? null : createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16)
}

function eventData(actor: Actor, type: Target, change: Change): Prisma.AdminAuditEventCreateManyInput | undefined {
  const row = change.after ?? change.before
  if (!row || change.count === 0) return
  const before = snapshot(type, change.before)
  const after = snapshot(type, change.after)
  if (JSON.stringify(before) === JSON.stringify(after)) return
  const label = after?.name ?? after?.title ?? after?.playerName ?? before?.name ?? before?.title ?? before?.playerName
  return {
    actorId: actor.id, actorName: actor.ingameName,
    area: targets[type][0], targetType: type, targetId: String(row.id),
    targetLabel: String(label || type + " #" + row.id),
    action: !before ? "create" : !after ? "delete" : "update",
    before, after, affectedCount: change.count ?? 1,
  }
}

export async function recordChange(tx: Pick<Prisma.TransactionClient, "adminAuditEvent">, actor: Actor, type: Target, change: Change) {
  const data = eventData(actor, type, change)
  if (data) await tx.adminAuditEvent.create({ data })
}

export async function recordBatch(tx: Prisma.TransactionClient, actor: Actor, type: Target, changes: Change[]) {
  const data = changes.map(change => eventData(actor, type, change)).filter(event => event !== undefined)
  if (data.length) await tx.adminAuditEvent.createMany({ data })
}

// Keep the original snapshot, write and history entry in the same transaction.
// Concurrent edits to a row must not silently overwrite the recorded prior state.
export function audited<T extends Change>(actor: Actor, type: Target, mutate: (tx: Prisma.TransactionClient) => Promise<T>) {
  return prisma.$transaction(async tx => {
    const change = await mutate(tx)
    await recordChange(tx, actor, type, change)
    return change
  }, { isolationLevel: "RepeatableRead" })
}
