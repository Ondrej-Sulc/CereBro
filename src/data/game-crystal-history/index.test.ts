import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import snapshot from "./history.json"
import { crystalHistoryChangeScope, crystalHistoryObservations, getCrystalHistory } from "."

describe("retained crystal observations", () => {
  it("pins the latest normalized input and retains the November observations without release dates", () => {
    const bytes = readFileSync(resolve(__dirname, "../game-crystal-openings/catalog.json"))
    const source = JSON.parse(bytes.toString()) as { source: { observedAt: string; gachaSha256: string } }
    expect(crystalHistoryObservations.at(-1)).toMatchObject({
      inputSha256: createHash("sha256").update(bytes).digest("hex"),
      observedAt: source.source.observedAt,
      gachaSha256: source.source.gachaSha256,
    })
    expect(crystalHistoryChangeScope).toBe("champion-catalog-common-v1")
    expect(crystalHistoryObservations.map(value => value.definitionCount)).toEqual([2437, 2448, 2458, 2481])
    expect(snapshot.transitions[0].addedSourceIds).toHaveLength(11)
    expect(snapshot.transitions[0].removedSourceIds).toEqual([])
    expect(snapshot.transitions[0].changed).toHaveLength(12)
    expect(snapshot.transitions[1].addedSourceIds).toHaveLength(10)
    expect(snapshot.transitions[1].removedSourceIds).toEqual([])
    expect(snapshot.transitions[2].addedSourceIds).toHaveLength(23)
    expect(snapshot.transitions[2].removedSourceIds).toEqual([])
    expect(JSON.stringify(snapshot)).not.toMatch(/releasedAt|gameVersion|isAvailable/)
  })

  it("distinguishes first recorded additions from later changed existing definitions", () => {
    const december = crystalHistoryObservations[2].observedAt
    const banquet = crystalHistoryObservations[3].observedAt
    expect(getCrystalHistory(["superior_banquet_crystal_dec26"])).toMatchObject({ firstRecordedAt: banquet, presentInLatest: true })
    expect(getCrystalHistory(["nov2026_valiant_castellan_box"])).toMatchObject({ firstRecordedAt: "2026-11-05T14:05:24+00:00",
      lastRecordedAt: banquet, lastChangedRecordedAt: december, presentInLatest: true })
    expect(getCrystalHistory(["login_crystal_7_star_dec26"])).toMatchObject({ firstRecordedAt: december, presentInLatest: true })
    expect(getCrystalHistory(["1star_crystal"])).toMatchObject({ firstRecordedAt: "2026-11-03T09:10:42+00:00", lastChangedRecordedAt: null })
    expect(getCrystalHistory(["6star_empire_of_doom_saga_crystal"])).toMatchObject({ firstRecordedAt: "2026-11-03T09:10:42+00:00",
      records: expect.arrayContaining([expect.objectContaining({ changedFields: ["directChampionRewards"] })]) })
    expect(getCrystalHistory(["not_a_source_crystal"])).toBeNull()
  })
})
