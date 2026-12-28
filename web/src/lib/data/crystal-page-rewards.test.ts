import { expect, it, vi } from "vitest"
import { useRecordedCrystalOpenings } from "@/lib/data/fixtures/recorded-crystal-openings"
import { getRewardArtwork } from "@cerebro/core/data/game-reward-artwork"
import { crystalOddsSource, getCrystalOdds } from "@cerebro/core/data/game-crystal-odds"
import { loadCrystalPageRewards, type CrystalCatalogReward } from "./crystal-page-rewards"

it("reuses the published gold, fragment and crystal artwork for the exact Banquet rate rows", () => {
  useRecordedCrystalOpenings("superior_banquet_crystal_dec25")
  const opening = loadCrystalPageRewards("superior_banquet_crystal_dec25")!
  expect(opening.oddsVisuals["0:0"].imageUrl).toBe(getRewardArtwork("res", "sc")?.url)
  expect(opening.oddsVisuals["2:3"].imageUrl).toBe(getRewardArtwork("ebpf", "rare_event")?.url)
  expect(opening.oddsVisuals["2:0"].imageUrl).toBe(getRewardArtwork("ebp", "rare_event")?.url)
  expect(opening.oddsVisuals["4:9"]).toMatchObject({ href: "/crystals/jubilant_crystal_dec25" })
  expect(opening.oddsVisuals["4:9"].imageUrl).toMatch(/^https:\/\/storage.googleapis.com\//)
  expect(opening.oddsVisuals["4:0"].imageUrl).toBeNull()
  expect(opening.odds?.groups?.map(group => group.name)).toEqual(["PRIZE 5", "PRIZE 4", "PRIZE 3", "PRIZE 2", "PRIZE 1"])
})

it("links Paragon's exact Nexus drops and leaves its original rate evidence intact", () => {
  useRecordedCrystalOpenings("paragon_crystal_v2")
  const recorded = getCrystalOdds("paragon_crystal_v2", crystalOddsSource.gachaSha256)!
  const before = JSON.stringify(recorded)
  const opening = loadCrystalPageRewards("paragon_crystal_v2")!
  expect(opening.odds).toBe(recorded)
  expect(opening.odds?.groups?.[0].rows.map(row => row.percentValue)).toEqual(["1.25", "8", "33.2", "47.25", "8.3", "2"])
  expect(opening.oddsVisuals["0:5"].href).toBe("/crystals/sg_6star_nexus_crystal")
  expect(opening.oddsVisuals["0:5"].imageUrl).toMatch(/^https:\/\/storage.googleapis.com\/champion-images\/crystals\//)
  expect(opening.oddsVisuals["0:0"].imageUrl).toBeNull()
  expect(JSON.stringify(recorded)).toBe(before)
})

it("rejects recorded rates from a different opening snapshot", () => {
  const id = "paragon_crystal_v2"
  expect(getCrystalOdds(id, crystalOddsSource.gachaSha256)?.status).toBe("captured")
  const current = loadCrystalPageRewards(id)!
  expect(current.odds).toBeNull()
  expect(current.oddsVisuals).toEqual({})
  expect(current.rewardPresentation.hasRates).toBe(false)
  expect(current.otherRewards).toHaveLength(2)
})

it("skips champion card lookups without rates while keeping first editions and bonus triggers", () => {
  const catalog = new Map<string, CrystalCatalogReward>()
  const lookup = vi.spyOn(catalog, "get")
  const opening = loadCrystalPageRewards("vfh_beast_stars_and_garters_crystal", catalog)!
  expect(opening.odds?.status).not.toBe("captured")
  expect(opening.champions.find(row => row.championId === "beast")).toMatchObject({
    rarities: [7, 6, 5], firstEditionRarities: [7],
  })
  const bonus = opening.conditionalBonuses.find(row => row.trigger.type === "hcos" && row.trigger.gameId === "beast")!
  expect(bonus.rewards[0].data).toBe("ascension_token_champion_beast")
  expect(lookup).toHaveBeenCalledTimes(opening.otherRewards.length + opening.conditionalBonuses.flatMap(row => row.rewards).length)
})

it("does not expose raw selector object IDs as Jubilant reward names", () => {
  const opening = loadCrystalPageRewards("jubilant_crystal_dec25")!
  const rewards = opening.otherRewards
  for (const [id, name] of [["69152ddc4d51d164bc3ea06f", "7-STAR LIMITED POOL SELECTOR 2025"], ["690aa4e61db43a840da0c130", "7-STAR RARE CHAMPION SELECTOR"]]) {
    const reward = rewards.find(item => item.type === "sra" && item.data === id)!
    expect(reward).toBeDefined()
    expect(reward.displayName).toBe(name)
    expect(reward.imageUrl).toBe(getRewardArtwork("sra", id)?.url)
    expect(reward.imageUrl).toMatch(/^https:\/\/storage.googleapis.com\/champion-images\/rewards\/full\//)
    expect(reward.href).toBeNull()
  }
  expect(opening.champions.some(champion => champion.championId === "vision")).toBe(false)
})
