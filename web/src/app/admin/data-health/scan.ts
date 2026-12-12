import { prisma } from "@/lib/prisma"
import { canAccess, type AdminAccess } from "../navigation"
import { duplicateNames, portraitValid, rangeFindings, type Finding } from "./checks"

async function champions(): Promise<Finding[]> {
  const where = { isPlayable: true, releaseDate: { lte: new Date() } }
  const [roster, missing] = await Promise.all([
    prisma.champion.findMany({
      where, select: { id: true, name: true, images: true, _count: { select: { attacks: true, abilities: true } } },
    }),
    prisma.champion.findMany({ where: { ...where, prestigeData: { none: {} } }, select: { id: true } }),
  ])
  const noPrestige = new Set(missing.map(row => row.id))
  const issues: Finding[] = []
  for (const { id, name, images, _count } of roster) {
    const href = "/admin/champions?champion=" + id
    if (!_count.attacks) issues.push({ title: name, href: href + "&focus=attacks", detail: "No attacks", severity: "error" })
    if (!_count.abilities) issues.push({ title: name, href: href + "&focus=abilities", detail: "No linked abilities", severity: "error" })
    if (!portraitValid(images)) issues.push({ title: name, href, detail: "Missing or invalid primary portrait URL", severity: "error" })
    if (noPrestige.has(id)) issues.push({ title: name, href: "/admin/champions?tab=imports", detail: "No prestige data · Open bulk imports", severity: "review" })
  }
  return issues
}

async function abilities(): Promise<Finding[]> {
  const rows = await prisma.ability.findMany({
    select: { id: true, name: true, _count: { select: { champions: true, resistanceApplications: true } } },
  })
  const duplicate = duplicateNames(rows)
  const issues: Finding[] = []
  for (const { id, name, _count } of rows) {
    const record = { title: name + " #" + id, href: "/admin/abilities?ability=" + id + "&query=" + encodeURIComponent(name), severity: "review" as const }
    if (duplicate(name)) issues.push({ ...record, detail: "Possible duplicate name" })
    if (!_count.champions && !_count.resistanceApplications) issues.push({ ...record, detail: "No champion or resistance links" })
  }
  return issues
}

async function duels(): Promise<Finding[]> {
  const where = { status: "OUTDATED" as const }
  const rows = await prisma.champion.findMany({
    where: { duels: { some: where } }, select: { name: true, _count: { select: { duels: { where } } } },
  })
  return rows.map(({ name, _count }) => ({
    title: name, href: "/admin/duels?status=OUTDATED&q=" + encodeURIComponent(name),
    detail: _count.duels + " outdated duel " + (_count.duels === 1 ? "target" : "targets"), severity: "review",
  }))
}

async function quests(): Promise<Finding[]> {
  const plans = await prisma.questPlan.findMany({
    where: { status: { not: "ARCHIVED" }, OR: [{ encounters: { none: {} } }, { encounters: { some: { defenderId: null } } }] },
    select: { id: true, title: true, status: true, encounters: {
      where: { defenderId: null }, orderBy: { sequence: "asc" }, select: { sequence: true },
    } },
  })
  return plans.map(plan => ({
    title: plan.title, href: "/admin/quests/" + plan.id,
    severity: plan.status === "VISIBLE" && !plan.encounters.length ? "error" : "review",
    detail: (plan.status === "DRAFT" ? "Draft" : "Published") + (plan.encounters.length
      ? " · Missing defender in fights " + plan.encounters.map(row => row.sequence).join(", ")
      : " · No encounters"),
  }))
}

async function tactics() {
  const rows = await prisma.warTactic.findMany({ orderBy: { id: "asc" } })
  return rangeFindings(rows.map(row => ({
    ...row, group: String(row.season), label: "S" + row.season + " · " + (row.name || "Unnamed tactic"),
    href: "/admin/tactics?season=" + row.season,
  })))
}

async function bans() {
  const rows = await prisma.seasonBan.findMany({ include: { champion: { select: { name: true } } }, orderBy: { id: "asc" } })
  return rangeFindings(rows.map(row => ({
    ...row, group: row.season + ":" + row.championId, label: "S" + row.season + " · " + row.champion.name,
    href: "/admin/bans?season=" + row.season,
  })))
}

async function nodes() {
  const rows = await prisma.warNodeAllocation.findMany({
    include: { warNode: { select: { nodeNumber: true } }, nodeModifier: { select: { name: true } } }, orderBy: { id: "asc" },
  })
  return rangeFindings(rows.map(row => ({
    minTier: row.minTier || null, maxTier: row.maxTier || null,
    group: [row.season, row.mapType, row.warNodeId, row.nodeModifierId].join(":"),
    label: [row.season ? "S" + row.season : "All seasons", row.mapType, "Node " + row.warNode.nodeNumber, row.nodeModifier.name].join(" · "),
    href: "/admin/nodes?node=" + row.warNodeId + "&map=" + row.mapType,
  })))
}

const checks = { champions, abilities, duels, quests, tactics, bans, nodes }
export type Area = keyof typeof checks

export async function scanHealth(access: AdminAccess) {
  const areas = (Object.keys(checks) as Area[]).filter(area => canAccess(area, access))
  return Promise.all(areas.map(async area => {
    try {
      return { area, findings: await checks[area]() }
    } catch (error) {
      console.error("Admin data check failed", area, error)
      return { area, findings: null }
    }
  }))
}
