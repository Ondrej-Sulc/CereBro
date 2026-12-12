export const MCOC_TIER_PRESETS = [
  { name: "Elite (Tier 1)", min: 1, max: 1 },
  { name: "Expert (Tier 2)", min: 2, max: 2 },
  { name: "Challenger (Tiers 3–5)", min: 3, max: 5 },
  { name: "Hard (Tiers 6–9)", min: 6, max: 9 },
  { name: "Intermediate (Tiers 10–12)", min: 10, max: 12 },
]

export function validateRange(season: number, min?: number, max?: number) {
  if (!Number.isInteger(season) || season < 1) return "Enter a positive whole season number."
  if ([min, max].some(tier => tier !== undefined && (!Number.isInteger(tier) || tier < 1))) {
    return "Tiers must be positive whole numbers."
  }
  if (min !== undefined && max !== undefined && min > max) return "Minimum tier cannot exceed maximum tier."
}

export function tierLabel(min: number | null, max: number | null) {
  if (min && max) return min === max ? `Tier ${min}` : `Tiers ${min}–${max}`
  if (min) return `Tier ${min}+`
  if (max) return `Up to tier ${max}`
  return "All tiers"
}
