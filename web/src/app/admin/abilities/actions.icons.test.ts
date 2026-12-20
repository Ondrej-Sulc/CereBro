import { beforeEach, expect, it, vi } from "vitest"
import { effectIconTag, getEffectIconOverrides } from "@/lib/effect-icon-overrides"
import { deleteAbility, saveEffectIconOverride } from "./actions"

const mocks = vi.hoisted(() => ({
  ensureAdmin: vi.fn(), updateTag: vi.fn(), revalidatePath: vi.fn(),
  tx: {
    $queryRaw: vi.fn(),
    adminAuditEvent: { create: vi.fn() },
    systemConfig: { findUnique: vi.fn(), findMany: vi.fn(), upsert: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() },
    ability: { findUnique: vi.fn(), findMany: vi.fn(), delete: vi.fn() },
  },
}))
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn, revalidatePath: mocks.revalidatePath, updateTag: mocks.updateTag,
}))
vi.mock("@/lib/prisma", () => ({ prisma: {
  ...mocks.tx, $transaction: (fn: (tx: typeof mocks.tx) => unknown) => fn(mocks.tx),
} }))
vi.mock("@/lib/with-request-context", () => ({ withActionContext: (_: string, fn: unknown) => fn }))
vi.mock("../actions", () => ({ ensureAdmin: mocks.ensureAdmin }))

const { tx } = mocks
const target = { id: 8, name: "Rage" }
const key = "effect-icon:8"
const url = "https://storage.googleapis.com/champion-images/mcoc/glossary-icons/bleed.svg"
const choice = { abilityId: 7, modifier: "down" }
const value = JSON.stringify(choice)

beforeEach(() => {
  vi.resetAllMocks()
  mocks.ensureAdmin.mockResolvedValue({ id: "operator", ingameName: "Admin" })
  tx.$queryRaw.mockResolvedValue([target])
  tx.ability.findUnique.mockResolvedValue({ iconUrl: url })
})

it("requires management permission for both save and reset", async () => {
  mocks.ensureAdmin.mockRejectedValue(new Error("Denied"))
  for (const data of [choice, null]) await expect(saveEffectIconOverride(8, data)).rejects.toThrow("Denied")
  expect(mocks.ensureAdmin).toHaveBeenCalledWith("MANAGE_CHAMPIONS")
  expect(tx.$queryRaw).not.toHaveBeenCalled()
  expect(tx.adminAuditEvent.create).not.toHaveBeenCalled()
})

it("persists only a validated source reference and audits the previous and next choices", async () => {
  tx.systemConfig.findUnique.mockResolvedValue({ value: '{"symbol":"armor"}' })
  await saveEffectIconOverride(8, choice)
  expect(tx.ability.findUnique).toHaveBeenCalledWith({ where: { id: 7 }, select: { iconUrl: true } })
  expect(tx.systemConfig.upsert).toHaveBeenCalledWith({ where: { key }, create: { key, value }, update: { value } })
  expect(tx.adminAuditEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({
    area: "abilities", targetType: "Ability icon", targetId: "8", action: "update", actorId: "operator",
    before: { name: "Rage", symbol: "armor" }, after: { name: "Rage", ...choice },
  }) })
  expect(mocks.updateTag).toHaveBeenCalledWith(effectIconTag)
  expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/abilities")
})

it("stores symbols without retaining invalid previous data in history", async () => {
  tx.systemConfig.findUnique.mockResolvedValue({ value: '{"symbol":"attack","token":"secret"}' })
  await saveEffectIconOverride(8, { symbol: "armor", modifier: "duration" })
  expect(tx.systemConfig.upsert.mock.calls[0][0].create.value).toBe('{"symbol":"armor","modifier":"duration"}')
  expect(tx.adminAuditEvent.create.mock.calls[0][0].data.before).toEqual({ name: "Rage" })
})

it("resets just one override and skips duplicate audit entries for a second reset", async () => {
  tx.systemConfig.findUnique.mockResolvedValueOnce({ value })
  await saveEffectIconOverride(8, null)
  await saveEffectIconOverride(8, null)
  expect(tx.systemConfig.delete).toHaveBeenCalledWith({ where: { key } })
  expect(tx.adminAuditEvent.create).toHaveBeenCalledTimes(1)
  expect(tx.adminAuditEvent.create.mock.calls[0][0].data).toMatchObject({ action: "delete", before: { name: "Rage", ...choice } })
  expect(mocks.updateTag).toHaveBeenCalledWith(effectIconTag)
})

it("cleans up a deleted ability and refuses stale saves", async () => {
  tx.ability.delete.mockResolvedValue(target)
  await deleteAbility(8)
  expect(tx.systemConfig.deleteMany).toHaveBeenCalledWith({ where: { key } })
  tx.$queryRaw.mockResolvedValue([])
  await expect(saveEffectIconOverride(8, choice)).rejects.toThrow("Ability not found")
  expect(tx.systemConfig.upsert).not.toHaveBeenCalled()
})

it("rejects forged choices, unsupported modifiers and private or missing artwork", async () => {
  for (const data of [
    { symbol: "constructor" }, { symbol: "<svg/>" }, { symbol: "armor", url },
    { ...choice, symbol: "armor" }, { ...choice, modifier: "immunity" }, { abilityId: 0 },
  ]) await expect(saveEffectIconOverride(8, data)).rejects.toThrow("Invalid")
  await expect(saveEffectIconOverride(2.5, choice)).rejects.toThrow("Invalid")
  for (const iconUrl of [url + "?token=private", "https://example.com/bleed.svg", "data:image/svg+xml,<svg/>", null]) {
    tx.ability.findUnique.mockResolvedValue(iconUrl ? { iconUrl } : null)
    await expect(saveEffectIconOverride(8, choice)).rejects.toThrow("unavailable")
  }
  expect(tx.systemConfig.upsert).not.toHaveBeenCalled()
  expect(tx.adminAuditEvent.create).not.toHaveBeenCalled()
  expect(mocks.updateTag).not.toHaveBeenCalled()
})

it("publishes valid overrides by current name while ignoring malformed, unrelated and stale config", async () => {
  tx.systemConfig.findMany.mockResolvedValue([
    { key, value }, { key: "effect-icon:7", value: '{"symbol":"health"}' },
    { key: "effect-icon:9", value: '{"abilityId":10}' }, { key: "effect-icon:51", value },
    { key: "effect-icon:011", value }, { key: "other-token:11", value },
    { key: "effect-icon:12", value: "invalid" }, { key: "effect-icon:13", value: JSON.stringify({ url }) },
    { key: "effect-icon:14", value: '{"symbol":"armor","private":"secret"}' },
  ])
  tx.ability.findMany.mockResolvedValue([
    { id: 7, name: "Bleed", iconUrl: url }, { ...target, name: "Renamed" },
    { id: 9, name: "Ignore" }, { id: 10, name: "Unsafe", iconUrl: url + "?token=secret" },
  ])
  expect(await getEffectIconOverrides()).toEqual({ Renamed: { url, ...choice }, Bleed: { symbol: "health" } })
  expect(tx.systemConfig.findMany.mock.calls[0][0].where).toEqual({ key: { startsWith: "effect-icon:" } })
  expect(tx.ability.findMany.mock.calls[0][0].where.id.in).toEqual([8, 7, 9, 10, 51])
})
