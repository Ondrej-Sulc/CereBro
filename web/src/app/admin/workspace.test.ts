import { describe, expect, it, vi } from "vitest"
import { adminGroups, adminHref, tools, type AdminAccess } from "./navigation"
import { isCleanupCandidate } from "./discord/guilds"
import { getWorkQueues } from "./work-queues"
import { tierLabel, validateRange } from "@/components/admin/war-range"

const db = vi.hoisted(() => ({
  warVideo: { count: vi.fn().mockResolvedValue(0) },
  duel: { count: vi.fn().mockResolvedValue(2) },
  questPlan: { count: vi.fn().mockResolvedValue(1) },
  player: { count: vi.fn().mockResolvedValue(5) },
  alliance: { count: vi.fn().mockResolvedValue(4) },
  supportDonation: { count: vi.fn().mockResolvedValue(3) },
  rosterUploadEvent: { count: vi.fn().mockResolvedValue(6) },
}))
vi.mock("@/lib/prisma", () => ({ prisma: db }))

const full = { isBotAdmin: true, permissions: [] }
function routes(access: AdminAccess) {
  return adminGroups(access).flatMap(group => group.ids.map(adminHref))
}

describe("admin workspace", () => {
  it("only requests work that the current admin can open", async () => {
    vi.clearAllMocks()
    const access = { isBotAdmin: false, permissions: ["MANAGE_QUESTS"] }
    expect(routes(access)).toEqual(["/admin", "/admin/data-health", "/admin/quests"])
    expect(await getWorkQueues(access)).toEqual([
      { id: "quests", label: "Draft quests", href: "/admin/quests?status=DRAFT", count: 1 },
    ])
    expect(db.questPlan.count).toHaveBeenCalledWith({ where: { status: "DRAFT" } })
    for (const [name, model] of Object.entries(db)) {
      if (name !== "questPlan") expect(model.count).not.toHaveBeenCalled()
    }
  })

  it("includes each tool once and keeps real zeroes separate from failed counts", async () => {
    const all = routes(full)
    expect(new Set(all).size).toBe(Object.keys(tools).length)
    expect(all.length).toBe(20)
    db.alliance.count.mockRejectedValueOnce(new Error("unavailable"))
    const queues = await getWorkQueues(full)
    expect(queues).toHaveLength(8)
    expect(queues.find(queue => queue.id === "war-videos")?.count).toBe(0)
    expect(queues.find(queue => queue.id === "alliances")?.count).toBeNull()
    for (const queue of queues) expect(all).toContain(queue.href.split(/[?#]/)[0])
    expect(db.supportDonation.count).toHaveBeenCalledWith({ where: {
      status: "succeeded", anonymizedAt: null, deletedAt: null, consentRevoked: false,
      playerId: null, discordId: null, botUserId: null,
    } })
  })

  it("limits the business report to the same administrators as payment management", () => {
    expect(routes({ isBotAdmin: false, permissions: ["VIEW_INSIGHTS"] })).not.toContain("/admin/business")
    expect(routes({ isBotAdmin: false, permissions: ["MANAGE_SYSTEM"] })).toContain("/admin/business")
  })

  it("never exposes extra tools to accounts with unknown permissions", async () => {
    const access = { isBotAdmin: false, permissions: ["UNKNOWN"] }
    expect(routes(access)).toEqual(["/admin"])
    expect(await getWorkQueues(access)).toEqual([])
  })

  it("excludes unknown counts and the protected server from Discord cleanup", () => {
    expect(isCleanupCandidate({})).toBe(false)
    expect(isCleanupCandidate({ approximate_member_count: 1, alliances: [{ id: "GLOBAL", name: "Home", playerCount: 0 }] })).toBe(false)
    expect(isCleanupCandidate({ approximate_member_count: 0 })).toBe(true)
    expect(isCleanupCandidate({ approximate_member_count: 1 })).toBe(true)
    expect(isCleanupCandidate({ approximate_member_count: 2 })).toBe(false)
  })

  it("allows open-ended war rules and rejects reversed, zero and fractional input", () => {
    expect(validateRange(23, undefined, 5)).toBeUndefined()
    expect(validateRange(23, 1)).toBeUndefined()
    expect(validateRange(23, 6, 5)).toBeTruthy()
    expect(validateRange(23, 0)).toBeTruthy()
    expect(validateRange(3.2)).toBeTruthy()
    expect(validateRange(2_147_483_647, 1, 2_147_483_647)).toBeUndefined()
    expect(validateRange(2_147_483_648)).toMatch(/Season/)
    expect(validateRange(1, 2_147_483_648)).toMatch(/Minimum tier/)
    expect(validateRange(1, undefined, 2_147_483_648)).toMatch(/Maximum tier/)
    expect(tierLabel(null, null)).toBe("All tiers")
    expect(tierLabel(5, 5)).toBe("Tier 5")
    expect(tierLabel(null, 5)).toBe("Up to tier 5")
  })
})
