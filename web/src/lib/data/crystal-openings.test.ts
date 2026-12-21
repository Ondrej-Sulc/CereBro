import { expect, it } from "vitest"
import { loadCrystalOpening } from "./crystal-openings"
import { getCrystalOdds } from "@cerebro/core/data/game-crystal-odds"

it("keeps the Banquet source opening's material and nested rewards separate from its champion pool", () => {
  const result = loadCrystalOpening("superior_banquet_crystal_dec25")!
  expect(result).not.toBeNull()
  expect(result.id).toBe("superior_banquet_crystal_dec25")
  const types = new Set(result.categories.flatMap(category => category.rewards.map(reward => reward.type)))
  expect(types.size).toBeGreaterThan(1)
  expect(types.has("res")).toBe(true)
  expect([...types].some(type => ["bp", "ebp", "ebpf"].includes(type))).toBe(true)
  expect(result.source.gachaSha256).toBe("401ca18c41fafb58ca94c40d5f99805b880146cba02b6a4ef546e6915653a891")
  expect(loadCrystalOpening("missing")).toBeNull()
})

it("keeps historical drop rates out of the December opening", () => {
  const id = "paragon_crystal_v2"
  expect(getCrystalOdds(id)?.status).toBe("captured")
  expect(loadCrystalOpening(id)?.odds).toBeNull()
})
