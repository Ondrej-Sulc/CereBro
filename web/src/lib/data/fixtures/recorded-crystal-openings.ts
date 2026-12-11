import { onTestFinished, vi } from "vitest"
import * as openings from "@cerebro/core/data/game-crystal-openings"
import { createCrystalOpeningCatalog } from "@cerebro/core/domain/crystal-openings"
import snapshot from "./recorded-crystal-openings.json"

// Exact opening rows and their dependencies from the November catalog at ccf79cfe.
// Opening catalog SHA-256: 854ccaa52e261475420edf507f5da8f0f12bdeb269778ebc2ce68d362b3b8091.
// The real odds loader receives the original Gacha hash of each archived opening.
const recorded = createCrystalOpeningCatalog(snapshot)

export function useRecordedCrystalOpenings(...ids: string[]) {
  const selected = new Set(ids)
  for (const id of selected) {
    if (!recorded.getCrystalOpening(id)) throw new Error(`Missing recorded crystal opening: ${id}`)
  }
  const getCurrentOpening = openings.getCrystalOpening
  const lookup = vi.spyOn(openings, "getCrystalOpening").mockImplementation(id => {
    if (selected.size && !selected.has(id)) return getCurrentOpening(id)
    return recorded.getCrystalOpening(id) ?? getCurrentOpening(id)
  })
  onTestFinished(() => { lookup.mockRestore() })
}
