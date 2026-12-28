import type { AscensionEffects, ChampionAscensionRules } from "./champion-ascension"

/** A known no-tier rule clamps to zero; missing data never grants an ascension. */
export function clampRecordedAscensionLevel(rules: Pick<ChampionAscensionRules, "maxLevel"> | null | undefined, level: number) {
  if (!rules || !Number.isFinite(level)) return 0
  return Math.max(0, Math.min(rules.maxLevel, Math.round(level)))
}

/**
 * Compose incremental Attack/Health bonuses from completed exact-rule steps.
 * CR/Might remain additive; raw step tuning is unchanged. No integer rounding or
 * prestige calculation here. See docs/champion-combat-ascension.md for evidence.
 */
export function getAscensionEffects(rules: ChampionAscensionRules | null | undefined, level: number): AscensionEffects {
  const target = clampRecordedAscensionLevel(rules, level)
  return (rules?.steps ?? []).filter(step => step.level <= target).reduce((result, step) => ({
    attackMultiplier: result.attackMultiplier * (1 + step.attackBonus), healthMultiplier: result.healthMultiplier * (1 + step.healthBonus),
    challengeRating: result.challengeRating + step.challengeRating, mightGain: result.mightGain + step.mightGain,
  }), { attackMultiplier: 1, healthMultiplier: 1, challengeRating: 0, mightGain: 0 })
}
