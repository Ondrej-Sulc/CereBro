import { describe, expect, it, vi } from "vitest"
import { canAccess } from "../navigation"
import { auditWhere, changedFields } from "./filters"
import { audited, recordChange } from "@/lib/admin-audit"

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  adminAuditEvent: { create: vi.fn() },
}))
vi.mock("@/lib/prisma", () => ({ prisma: db }))
const actor = { id: "player1", ingameName: "Admin" }
const tx = db as unknown as Parameters<typeof recordChange>[0]

describe("admin audit history", () => {
  it("requires a full admin even for staff with multiple permissions", () => {
    expect(canAccess("audit-log", { isBotAdmin: false, permissions: ["MANAGE_SYSTEM", "MANAGE_USERS", "VIEW_INSIGHTS"] })).toBe(false)
    expect(canAccess("audit-log", { isBotAdmin: true, permissions: [] })).toBe(true)
  })

  it("records the actor and selected permission fields without unrelated information", async () => {
    const before = { id: "user", permissions: [], isBotAdmin: false, discordId: "private" }
    await recordChange(tx, actor, "Permissions", { before, after: { ...before, permissions: ["MANAGE_USERS"] } })
    const event = db.adminAuditEvent.create.mock.lastCall?.[0].data
    expect(event).toMatchObject({
      actorId: actor.id, actorName: actor.ingameName, targetId: "user", action: "update",
      before: { permissions: [] }, after: { permissions: ["MANAGE_USERS"] },
    })
    expect(JSON.stringify(event)).not.toContain("private")
    expect(changedFields(event.before, event.after)).toEqual([{ key: "permissions", before: [], after: ["MANAGE_USERS"] }])
  })

  it("redacts payment information and private video URLs", async () => {
    await recordChange(tx, actor, "Support link", { after: { id: "payment", linked: true, email: "private" } })
    expect(db.adminAuditEvent.create.mock.lastCall?.[0].data.after).toEqual({ linked: true })
    await recordChange(tx, actor, "Quest", { after: { id: 1, videoUrl: "private" } })
    const data = db.adminAuditEvent.create.mock.lastCall?.[0].data
    expect(data.after.videoRevision).toHaveLength(16)
    expect(JSON.stringify(data)).not.toContain("private")
  })

  it("audits attribution changes without storing video URLs or counting reordering", async () => {
    db.adminAuditEvent.create.mockClear()
    const videos = [{ videoUrl: "private-a", playerId: "p1" }, { videoUrl: "private-b", playerId: "p2" }]
    const before = { id: "fight", videos }
    await recordChange(tx, actor, "Encounter", { before, after: { id: "fight", videos: [...videos].reverse() } })
    expect(db.adminAuditEvent.create).not.toHaveBeenCalled()
    await recordChange(tx, actor, "Encounter", {
      before, after: { id: "fight", videos: [{ ...videos[0], playerId: "p3" }, videos[1]] },
    })
    const event = db.adminAuditEvent.create.mock.lastCall?.[0].data
    expect(event.after.videos).toContainEqual({ playerId: "p3", revision: expect.any(String) })
    expect(JSON.stringify(event)).not.toContain("private-")
  })

  it("ignores no-op edits and reports deletion with the prior values", async () => {
    db.adminAuditEvent.create.mockClear()
    const before = { id: 42, name: "Slow", categories: [{ id: 1 }, { id: 2 }] }
    await recordChange(tx, actor, "Ability", { before, after: { ...before, categories: [...before.categories].reverse() } })
    expect(db.adminAuditEvent.create).not.toHaveBeenCalled()
    await recordChange(tx, actor, "Ability", { before })
    expect(db.adminAuditEvent.create.mock.lastCall?.[0].data).toMatchObject({
      action: "delete", targetLabel: "Slow", before: { categories: [1, 2] }, after: undefined,
    })
  })

  it("propagates log failures through the enclosing mutation transaction", async () => {
    db.$transaction.mockImplementationOnce(fn => fn(tx))
    db.adminAuditEvent.create.mockRejectedValueOnce(new Error("unavailable"))
    await expect(audited(actor, "Ability", async () => ({ after: { id: 1, name: "Slow" } }))).rejects.toThrow("unavailable")
  })

  it("combines text, time, section and action filters", () => {
    const where = auditWhere({ days: "7", area: "quests", action: "delete", query: "test" }, 7 * 86400000)
    expect(where).toMatchObject({ area: "quests", action: "delete", createdAt: { gte: new Date(0) } })
    expect(where.OR).toContainEqual({ actorName: { contains: "test", mode: "insensitive" } })
    expect(where.OR).toContainEqual({ targetId: { contains: "test", mode: "insensitive" } })
  })
})
