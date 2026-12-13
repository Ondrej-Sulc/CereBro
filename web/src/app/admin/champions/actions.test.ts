import { beforeEach, expect, it, vi } from "vitest"
import { clearCache, getFromCache } from "@/lib/cache"

const mocks = vi.hoisted(() => ({ ensureAdmin: vi.fn(), findUnique: vi.fn(), update: vi.fn(), log: vi.fn(), revalidatePath: vi.fn() }))
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: (fn: (tx: unknown) => unknown) => fn({ adminAuditEvent: { create: mocks.log }, champion: { findUnique: mocks.findUnique, update: mocks.update } }) } }))
vi.mock("../actions", () => ({ ensureAdmin: mocks.ensureAdmin }))
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath, revalidateTag: vi.fn() }))
vi.mock("@/lib/with-request-context", () => ({ withActionContext: (_name: string, handler: unknown) => handler }))
vi.mock("@cerebro/core/services/openRouterService", () => ({ OpenRouterService: vi.fn() }))
vi.mock("@/lib/ability-draft-service", () => ({ generateAbilityDraft: vi.fn(), saveAbilityDraft: vi.fn() }))
vi.mock("@cerebro/core/services/mcocGameTagsImportService", () => ({ importMcocGameTags: vi.fn(), parseMcocChampionTagsJson: vi.fn(), parseMcocGameTagsJson: vi.fn(), parseMcocHeroTiersJson: vi.fn() }))

import { updateChampionDetails } from "./actions"

const details = { name: "Collector", shortName: "Collector", class: "COSMIC", obtainable: [] }

beforeEach(() => {
  clearCache("all-champions-", true)
  vi.resetAllMocks()
  mocks.ensureAdmin.mockResolvedValue({ id: "operator", ingameName: "Admin" })
  mocks.update.mockImplementation(({ data }) => ({ id: 1, ...data }))
  mocks.findUnique.mockResolvedValue({ id: 1, name: "Original", isPlayable: false })
})

it("refreshes the fight lookup and catalog after a champion edit", async () => {
  const keys = ["all-champions-fights-v1", "all-champions-full-v9"]
  for (const key of keys) await getFromCache(key, 3600, async () => "Original")
  await updateChampionDetails(1, { ...details, releaseDate: null })
  for (const key of keys) {
    expect(await getFromCache(key, 3600, async () => "Collector")).toBe("Collector")
  }
})

it("preserves an unknown NPC release date when editing champion details", async () => {
  await updateChampionDetails(1, { ...details, releaseDate: null })
  expect(mocks.ensureAdmin).toHaveBeenCalledWith("MANAGE_CHAMPIONS")
  expect(mocks.update).toHaveBeenCalledWith({ where: { id: 1 }, select: expect.objectContaining({ isPlayable: true }), data: { ...details, slug: "collector", releaseDate: null } })
  expect(mocks.log).toHaveBeenCalledWith({ data: expect.objectContaining({
    actorId: "operator", targetId: "1", before: { name: "Original" }, after: expect.objectContaining({ releaseDate: null }),
  }) })
})

it("still requires a release date for playable champions", async () => {
  mocks.findUnique.mockResolvedValue({ isPlayable: true })
  await expect(updateChampionDetails(1, { ...details, releaseDate: null })).rejects.toThrow("Release date is required for playable champions")
  expect(mocks.update).not.toHaveBeenCalled()
  expect(mocks.revalidatePath).not.toHaveBeenCalled()
})

it("keeps known playable release dates unchanged", async () => {
  mocks.findUnique.mockResolvedValue({ isPlayable: true })
  const releaseDate = new Date("2014-12-10T00:00:00Z")
  await updateChampionDetails(1, { ...details, releaseDate })
  expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ releaseDate }) }))
})

it("rejects invalid dates and missing champions without writing", async () => {
  await expect(updateChampionDetails(1, { ...details, releaseDate: new Date("invalid") })).rejects.toThrow("Invalid release date")
  mocks.findUnique.mockResolvedValue(null)
  await expect(updateChampionDetails(999, { ...details, releaseDate: null })).rejects.toThrow("Champion not found")
  expect(mocks.update).not.toHaveBeenCalled()
})
