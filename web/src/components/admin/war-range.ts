export const MCOC_TIER_PRESETS = [
  { name: "Elite (Tier 1)", min: 1, max: 1 },
  { name: "Expert (Tier 2)", min: 2, max: 2 },
  { name: "Challenger (Tiers 3–5)", min: 3, max: 5 },
  { name: "Hard (Tiers 6–9)", min: 6, max: 9 },
  { name: "Intermediate (Tiers 10–12)", min: 10, max: 12 },
]

export function validateRange(season: number, min?: number, max?: number) {
  const valid = (value: number) => Number.isInteger(value) && value >= 1 && value <= 2_147_483_647
  const hint = " must be a whole number between 1 and 2,147,483,647."
  if (!valid(season)) return "Season" + hint
  if (min !== undefined && !valid(min)) return "Minimum tier" + hint
  if (max !== undefined && !valid(max)) return "Maximum tier" + hint
  if (min !== undefined && max !== undefined && min > max) return "Minimum tier cannot exceed maximum tier."
}

export function tierLabel(min: number | null, max: number | null) {
  if (min && max) return min === max ? `Tier ${min}` : `Tiers ${min}–${max}`
  if (min) return `Tier ${min}+`
  if (max) return `Up to tier ${max}`
  return "All tiers"
}
