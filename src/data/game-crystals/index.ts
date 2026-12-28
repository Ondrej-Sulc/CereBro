import snapshot from "./catalog.json"
import artwork from "./artwork.json"
import { createCrystalCatalog, type ChampionCrystal } from "../../domain/champion-crystals"
import { getCrystalAvailability, getCrystalAvailabilityReview, isCrystalAcquisitionSource } from "./availability"

// Server consumers import this entry point; clients receive a single champion projection.
const catalog = createCrystalCatalog(snapshot, artwork)

export const getChampionCrystals = (gameId: string | null) => {
  const result = catalog.forChampion(gameId)
  const asOf = new Date().toISOString().slice(0, 10)
  return { ...result, crystals: result.crystals.flatMap(crystal => {
    const sourceIds = crystal.sourceIds.filter(isCrystalAcquisitionSource)
    const availabilitySourceId = sourceIds.includes(crystal.family?.id ?? "") ? crystal.family!.id : sourceIds[0]
    return sourceIds.length ? [{ ...crystal, sourceIds, availabilitySourceId, availability: getCrystalAvailability(availabilitySourceId, asOf) }] : []
  }) }
}

// Copy all mutable preview fields both from the catalog and for each caller.
function previewCrystal(crystal: ChampionCrystal, sourceIds = [...crystal.sourceIds]) {
  return {
    name: crystal.name, sourceIds, rarities: [...crystal.rarities],
    isMainPool: crystal.isMainPool, selection: crystal.selection && { ...crystal.selection },
    artworkUrl: crystal.artworkUrl, family: crystal.family && { ...crystal.family },
  }
}

// Keep only the static preview. Full details resolve availability for the current UTC day.
function buildChampionCrystalSummary(result: ReturnType<typeof catalog.forChampion>) {
  const otherCounts: Record<string, number> = {}
  const crystals: ReturnType<typeof previewCrystal>[] = []
  for (const crystal of result.crystals) {
    if (crystal.isMainPool) {
      const sourceIds = crystal.sourceIds.filter(isCrystalAcquisitionSource)
      if (sourceIds.length) crystals.push(previewCrystal(crystal, sourceIds))
    } else if (crystal.sourceIds.some(isCrystalAcquisitionSource)) {
      for (const rarity of crystal.rarities) otherCounts[rarity] = (otherCounts[rarity] ?? 0) + 1
    }
  }
  return { observedAt: result.observedAt, crystals, otherCounts }
}

const summaries = new Map<string, ReturnType<typeof buildChampionCrystalSummary>>()
export function getChampionCrystalSummary(gameId: string | null) {
  let summary = gameId && summaries.get(gameId)
  if (!summary) {
    const result = catalog.forChampion(gameId)
    summary = buildChampionCrystalSummary(result)
    // Only catalog matches can occupy the cache, even when all sources are excluded.
    if (gameId && result.crystals.length) summaries.set(gameId, summary)
  }
  return {
    observedAt: summary.observedAt,
    crystals: summary.crystals.map(crystal => previewCrystal(crystal)),
    otherCounts: { ...summary.otherCounts },
  }
}

export const crystalCatalogSource = catalog.source
let families: ReturnType<typeof reviewedFamilies> | undefined
const reviewedFamilies = () => catalog.listCrystalFamilies().map(family => ({ ...family,
  availabilityReview: getCrystalAvailabilityReview(family.variants.flatMap(variant => variant.sourceIds)),
}))
export const getCrystalFamilies = () => families ??= reviewedFamilies()
export const getCrystalDetails = (id: string) => {
  const details = catalog.getCrystalDetails(id)
  return details ? { ...details, availabilityReview: getCrystalAvailabilityReview(details.variants.flatMap(variant => variant.sourceIds)) } : null
}
export const getCrystalPresentation = (id: string) => catalog.getCrystalPresentation(id)
export const getCrystalChampions = () => catalog.listCrystalChampions()
