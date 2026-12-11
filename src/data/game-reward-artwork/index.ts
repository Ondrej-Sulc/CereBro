import manifest from "./manifest.json"
import palette from "./palette.json"
import corrections from "./corrections.json"
import rankGemCorrections from "./rank-gem-corrections.json"
import { createRewardArtworkCatalog, createRewardColorPalette, createLocalRewardArtworkCatalog, type RewardArtworkRole } from "../../domain/reward-artwork"
import { crystalHistoryObservations } from "../game-crystal-history"

// Server-only sidecar; callers project selected reward images into client data.
const colorPalette = createRewardColorPalette(palette)
const artworkObservation = crystalHistoryObservations.find(observation =>
  observation.gachaSha256 === manifest.source.gachaSha256 &&
  observation.inputSha256 === manifest.source.openingCatalogSha256 &&
  observation.observedAt === manifest.source.observedAt)
if (!artworkObservation) throw new Error("Reward artwork source is missing from crystal history")
const artworkSource = {
  gachaSha256: artworkObservation.gachaSha256,
  openingCatalogSha256: artworkObservation.inputSha256,
  colorPalette,
}
const catalog = createRewardArtworkCatalog(manifest, artworkSource)
const corrected = createLocalRewardArtworkCatalog(corrections, artworkSource)
const rankGems = createLocalRewardArtworkCatalog(rankGemCorrections, artworkSource)
if (JSON.stringify(corrected.source.registries) !== JSON.stringify(catalog.source.registries)) throw new Error("Reward correction registry mismatch")
for (const row of corrections.assets) {
  const original = catalog.getRewardArtwork(row.type, row.data, row.role as RewardArtworkRole)
  if (original && (original.reference !== row.reference || original.inputSha256 !== row.inputSha256)) throw new Error("Reward correction changes its native texture")
}
if (JSON.stringify(rankGems.source.registries) !== JSON.stringify(catalog.source.registries)) throw new Error("Rank gem correction registry mismatch")
for (const row of rankGemCorrections.assets) {
  const original = catalog.getRewardArtwork(row.type, row.data, row.role as RewardArtworkRole)
  if (!original || original.reference !== row.reference || original.inputSha256 !== row.inputSha256) throw new Error("Rank gem correction changes its native texture")
}
export function getRewardArtwork(type: string | null | undefined, data: string | null | undefined, role?: RewardArtworkRole) {
  return rankGems.getRewardArtwork(type, data, role) ?? corrected.getRewardArtwork(type, data, role) ?? catalog.getRewardArtwork(type, data, role)
}
export function getRewardArtworkStatus(type: string, data: string, role?: RewardArtworkRole) {
  const asset = getRewardArtwork(type, data, role)
  return asset ? { status: "resolved" as const, asset } : catalog.getRewardArtworkStatus(type, data, role)
}
export const rewardArtworkSource = catalog.source
export const rewardArtworkCoverage = catalog.coverage
export const rewardArtworkCorrectionCoverage = corrected.coverage
export const rewardClassColors = colorPalette.colors
export const rewardColorPaletteSource = colorPalette.source
