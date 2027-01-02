import { beforeEach, expect, it, vi } from "vitest"
import { clearCache, getFromCache } from "@/lib/cache"

const mocks = vi.hoisted(() => ({ ensureAdmin: vi.fn(), findUnique: vi.fn(), update: vi.fn(), log: vi.fn(), revalidatePath: vi.fn() }))
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: (fn: (tx: unknown) => unknown) => fn({ adminAuditEvent: { create: mocks.log }, champion: { findUnique: mocks.findUnique, update: mocks.update } }) } }))
vi.mock("../actions", () => ({ ensureAdmin: mocks.ensureAdmin }))
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath, revalidateTag: vi.fn() }))
vi.mock("@/lib/with-request-context", () => ({ withActionContext: (_name: string, handler: unknown) => handler }))
vi.mock("@cerebro/core/services/openRouterService", () => ({ OpenRouterService: vi.fn() }))
vi.mock("@/lib/ability-draft-service", () => ({ generateAbilityDraft: vi.fn(), saveAbilityDraft: vi.fn() }))
vi.mock("@cerebro/core/services/mcocGameTagsImportService", async importOriginal => ({
  ...await importOriginal<typeof import("@cerebro/core/services/mcocGameTagsImportService")>(),
  importMcocGameTags: vi.fn(),
}))

import { importMcocGameTags } from "@cerebro/core/services/mcocGameTagsImportService"
import { ChampionImportError } from "@cerebro/core/services/mcocImportValidation"
import { syncTagsFromGameData, updateChampionDetails } from "./actions"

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

function tagFiles(tags = '{"tags":{}}') {
  const form = new FormData()
  form.set("champion_display", new File(["{}"], "champion_display.json"))
  form.set("tags", new File([tags], "tags.json"))
  form.set("hero_tiers", new File(["{}"], "hero_tiers.json"))
  return form
}

it("returns tag file errors to the admin without writes or cache invalidation", async () => {
  const missing = tagFiles()
  missing.set("tags", "not a file")
  expect(await syncTagsFromGameData(missing)).toEqual({ error: expect.stringContaining("tags.json") })
  expect(await syncTagsFromGameData(tagFiles("{}"))).toEqual({ error: expect.stringMatching(/tags/i) })
  expect(importMcocGameTags).not.toHaveBeenCalled()
  expect(mocks.revalidatePath).not.toHaveBeenCalled()
})

it("returns the importer's validation message without flushing champion data", async () => {
  const error = "Champion references unknown tag ID in tags.json"
  vi.mocked(importMcocGameTags).mockRejectedValue(new ChampionImportError(error))
  const key = "all-champions-fights-v1"
  await getFromCache(key, 3600, async () => "Original")
  expect(await syncTagsFromGameData(tagFiles())).toEqual({ error })
  expect(await getFromCache(key, 3600, async () => "Reloaded")).toBe("Original")
  expect(mocks.revalidatePath).not.toHaveBeenCalled()
})

it("propagates unexpected tag failures for server action reporting", async () => {
  const failure = new Error("private database detail")
  vi.mocked(importMcocGameTags).mockRejectedValue(failure)
  await expect(syncTagsFromGameData(tagFiles())).rejects.toBe(failure)
  expect(mocks.revalidatePath).not.toHaveBeenCalled()
})

it("returns the tag report and refreshes champion data after a successful sync", async () => {
  const report = {
    sourceChampions: 0, dedupedChampions: 0, sourceTags: 0, sourceGenderTiers: 0,
    genderTagged: 0, genderMissing: 0, updated: 0, skipped: [], blocked: [], deletedTags: 0,
  }
  vi.mocked(importMcocGameTags).mockResolvedValue(report)
  expect(await syncTagsFromGameData(tagFiles())).toEqual(report)
  expect(mocks.ensureAdmin).toHaveBeenCalledWith("MANAGE_CHAMPIONS")
  expect(importMcocGameTags).toHaveBeenCalledWith(expect.anything(), {
    champions: {}, tags: { tags: {} }, heroTiers: {},
  }, { write: true, pruneUnusedTags: true })
  expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/champions")
})
