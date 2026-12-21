// A publisher can confirm a single drop without disclosing the full odds table.
// Keep this evidence separate from snapshot-bound in-game disclosures.
const jubilant2026 = {
  openingId: "superior_banquet_crystal_dec26",
  rewardId: "jubilant_crystal_dec26",
  description: "A 2026 Superior Banquet Grace Crystal has an 8% chance to drop a Jubilant Crystal. Grandmaster’s Grace guarantees one within 15 openings.",
  sourceUrl: "https://playcontestofchampions.com/news/latverian-vaults-summary/",
} as const

export function getCrystalRateAnnouncement(id: string) {
  return id === jubilant2026.openingId || id === jubilant2026.rewardId ? jubilant2026 : null
}
