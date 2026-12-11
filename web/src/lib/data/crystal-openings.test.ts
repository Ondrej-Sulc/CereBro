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
  expect(result.source.gachaSha256).toBe("f40edcab981bc1e7bfa713d4af1e71c60e4b8095a75e4f4e62b4195bb8cafca0")
  expect(loadCrystalOpening("missing")).toBeNull()
})

it("keeps historical drop rates out of the December opening", () => {
  const id = "paragon_crystal_v2"
  expect(getCrystalOdds(id)?.status).toBe("captured")
  expect(loadCrystalOpening(id)?.odds).toBeNull()
})
