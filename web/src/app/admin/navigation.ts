import {
  Activity, Ban, ClipboardCheck, History, Bug, Crosshair, Hash, Heart, LayoutDashboard, LineChart, ChartNoAxesCombined,
  Map, Server, Shield, Swords, Tags, Target, Users, Video, Youtube,
  type LucideIcon,
} from "lucide-react"
import type { Permission } from "@/lib/permissions"

export type AdminAccess = { isBotAdmin: boolean; permissions: string[] }

type Section = {
  title: string
  icon: LucideIcon
  permission?: Permission
  description: string
}

export const tools = {
  dashboard: { title: "Dashboard", icon: LayoutDashboard, description: "Review open work and jump to your admin tools." },
  "data-health": { title: "Data Health", icon: ClipboardCheck, description: "Find missing data and conflicting rules, then open the affected records." },
  "audit-log": { title: "Audit Log", icon: History, description: "Review recorded admin changes and compare field values." },
  insights: { title: "Insights", icon: LineChart, permission: "VIEW_INSIGHTS", description: "Track growth, Masteries usage, roster size and player prestige." },
  business: { title: "Business", icon: ChartNoAxesCombined, permission: "MANAGE_SYSTEM", description: "Compare support revenue, import results and operating costs." },
  usage: { title: "Upload usage", icon: Activity, permission: "VIEW_INSIGHTS", description: "Inspect roster processing across the web and Discord." },
  users: { title: "Users", icon: Users, permission: "MANAGE_USERS", description: "Find player profiles and manage admin permissions." },
  alliances: { title: "Alliances", icon: Shield, permission: "MANAGE_ALLIANCES", description: "Inspect members, features and AQ reminders." },
  discord: { title: "Discord servers", icon: Server, permission: "MANAGE_SYSTEM", description: "Check server membership and linked alliances." },
  champions: { title: "Champions", icon: Swords, permission: "MANAGE_CHAMPIONS", description: "Edit champion data and run bulk imports." },
  abilities: { title: "Abilities", icon: Tags, permission: "MANAGE_CHAMPIONS", description: "Organize abilities, categories and champion links." },
  duels: { title: "Duels", icon: Crosshair, permission: "MANAGE_CHAMPIONS", description: "Review suggestions and maintain duel targets." },
  quests: { title: "Quests", icon: Map, permission: "MANAGE_QUESTS", description: "Build quest plans, organize categories and publish guides." },
  "war-videos": { title: "Video queue", icon: Video, permission: "MANAGE_WAR_CONFIG", description: "Review submitted war videos and publication decisions." },
  bans: { title: "Season bans", icon: Ban, permission: "MANAGE_WAR_CONFIG", description: "Set champion restrictions by season and tier." },
  nodes: { title: "Nodes", icon: Hash, permission: "MANAGE_WAR_CONFIG", description: "Assign modifiers to nodes on each war map." },
  tactics: { title: "Tactics", icon: Target, permission: "MANAGE_WAR_CONFIG", description: "Configure attack and defense tags by season and tier." },
  support: { title: "Support", icon: Heart, permission: "MANAGE_SYSTEM", description: "Track funding, set costs and link payments." },
  youtube: { title: "YouTube", icon: Youtube, permission: "MANAGE_SYSTEM", description: "Manage authorization for the upload channel." },
  "debug-roster": { title: "Roster debugger", icon: Bug, permission: "MANAGE_SYSTEM", description: "Inspect OCR text and detection boxes in roster screenshots." },
} satisfies Record<string, Section>

export type ToolId = keyof typeof tools
const groups: { label: string; ids: ToolId[]; color: string }[] = [
  { label: "Overview", ids: ["dashboard", "data-health", "audit-log", "insights", "business", "usage"], color: "text-cyan-300" },
  { label: "Community", ids: ["users", "alliances", "discord"], color: "text-violet-300" },
  { label: "Game data", ids: ["champions", "abilities", "duels", "quests"], color: "text-sky-300" },
  { label: "Alliance war", ids: ["war-videos", "bans", "nodes", "tactics"], color: "text-amber-300" },
  { label: "System", ids: ["support", "youtube", "debug-roster"], color: "text-emerald-300" },
]

export function adminHref(id: ToolId) {
  return id === "dashboard" ? "/admin" : `/admin/${id}`
}

export function canAccess(id: ToolId, access: AdminAccess) {
  if (id === "dashboard" || access.isBotAdmin) return true
  if (id === "audit-log") return false
  if (id === "data-health") {
    return [tools.champions, tools.quests, tools.nodes].some(tool => access.permissions.includes(tool.permission))
  }
  return access.permissions.includes(tools[id].permission)
}

export function adminGroups(access: AdminAccess) {
  return groups.map(group => ({
    ...group,
    ids: group.ids.filter(id => canAccess(id, access)),
  })).filter(group => group.ids.length)
}

export function adminSection(id: ToolId) {
  return groups.find(group => group.ids.includes(id))!
}
