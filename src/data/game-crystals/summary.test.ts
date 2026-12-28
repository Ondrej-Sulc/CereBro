import { expect, it, vi } from "vitest"
import { getChampionCrystals, getChampionCrystalSummary } from "./index"

it("isolates the catalog and subsequent reads from edits to cold and warm summaries", () => {
  const first = getChampionCrystalSummary("domino")
  const expected = structuredClone(first)
  const opening = first.crystals.find(crystal => crystal.selection && crystal.family)!
  const id = opening.sourceIds[0]
  const originalDraw = opening.selection!.draw

  for (const summary of [first, getChampionCrystalSummary("domino")]) {
    const crystal = summary.crystals.find(row => row.sourceIds.includes(id))!
    crystal.name = "changed"
    crystal.family!.name = "changed"
    crystal.selection!.draw = 99
    crystal.rarities.length = 0
    crystal.sourceIds.length = 0
    summary.crystals.length = 0
    summary.otherCounts[7] = -1
    expect(getChampionCrystalSummary("domino")).toStrictEqual(expected)
  }

  const detail = getChampionCrystals("domino").crystals.find(row => row.sourceIds.includes(id))!
  expect(detail.selection!.draw).toBe(originalDraw)
  try {
    detail.selection!.draw = 99
    expect(getChampionCrystalSummary("domino")).toStrictEqual(expected)
  } finally {
    detail.selection!.draw = originalDraw
  }
})

it("keeps null, unknown and excluded-only champions empty on repeated reads", () => {
  for (const id of [null, "", "__proto__", "not_a_source_id", "thanos_deathless_trophy"]) {
    const summary = getChampionCrystalSummary(id)
    expect(summary).toStrictEqual({ observedAt: expect.any(String), crystals: [], otherCounts: {} })
    summary.otherCounts[7] = 1
    expect(getChampionCrystalSummary(id).otherCounts).toEqual({})
  }
})

it("keeps the preview stable while full availability rolls over at midnight UTC", () => {
  const status = () => getChampionCrystals("punisher").crystals
    .find(crystal => crystal.sourceIds.includes("greater_banquet_crystal_dec25"))?.availability.status
  vi.useFakeTimers({ toFake: ["Date"] })
  try {
    vi.setSystemTime(new Date("2026-01-02T23:59:59Z"))
    const summary = getChampionCrystalSummary("punisher")
    expect(status()).toBe("current_event")
    vi.setSystemTime(new Date("2026-01-03T00:00:00Z"))
    expect(getChampionCrystalSummary("punisher")).toStrictEqual(summary)
    expect(status()).toBe("past_event")
  } finally {
    vi.useRealTimers()
  }
})
