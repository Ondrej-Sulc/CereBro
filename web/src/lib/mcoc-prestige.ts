import { MCOC_PRESTIGE_RARITY_CURVES } from "./mcoc-prestige-rarity-curves";
import { maxRecordedAscensionForRarity, recordedAscensionStatBonus } from "@cerebro/core/data/game-ascension/limits";
import type { ChampionAscensionRules } from "@cerebro/core/domain/champion-ascension";
import { getAscensionEffects } from "@cerebro/core/domain/champion-ascension-effects";

export type McocPrestigeEndpoint = {
  champion?: { gameId: string | null };
  ratingSum?: number | null;
  rarity: number;
  rank: number;
  sig: number;
  prestige: number;
};

export type McocPrestigeStat = {
  rarity: number | null | undefined;
  rank: number;
  prestige: number | null | undefined;
};

export type McocPrestigePoint = {
  sig: number;
  prestige: number;
};

export type McocPrestigeLookupInput = {
  championId: number;
  rarity: number;
  rank: number;
  sigLevel: number;
  ascensionLevel?: number;
  fallbackPrestige?: number | null;
};

export function maxSigForRarity(rarity: number | null | undefined) {
  return rarity && rarity < 5 ? 99 : 200;
}

export function maxAscensionLevelForRarity(rarity: number | null | undefined) {
  return maxRecordedAscensionForRarity(rarity);
}

export function clampSigForRarity(sigLevel: number, rarity: number | null | undefined) {
  const maxSig = maxSigForRarity(rarity);
  return Math.max(0, Math.min(maxSig, Math.round(sigLevel)));
}

export function clampAscensionLevelForRarity(ascensionLevel: number, rarity: number | null | undefined) {
  const maxAscension = maxAscensionLevelForRarity(rarity);
  return Number.isFinite(ascensionLevel) ? Math.max(0, Math.min(maxAscension, Math.round(ascensionLevel))) : 0;
}

export function roundPrestigeToGameDisplay(value: number) {
  return value > 0 ? Math.round(value / 10) * 10 : 0;
}

export function ascensionPrestigeMultiplierForRarity(rarity: number | null | undefined, ascensionLevel: number) {
  // Prestige compounds by 8% per level (see docs/champion-prestige.md).
  // Apply to the base signature value, then round only the final display value.
  // Combat-stat tuning has a separate, exact-rule boundary below.
  // Keep levels supported by the December rules readable for historical owned builds.
  const maxLevel = Math.max(6, maxAscensionLevelForRarity(7));
  const level = Number.isFinite(ascensionLevel) ? Math.max(0, Math.min(maxLevel, Math.round(ascensionLevel))) : 0;
  return rarity === 7 && level > 0 ? Math.pow(1.08, level) : 1;
}

export function applyAscensionToPrestige(
  value: number | null | undefined,
  rarity: number | null | undefined,
  ascensionLevel: number
) {
  if (value == null) return null;
  return roundPrestigeToGameDisplay(value * ascensionPrestigeMultiplierForRarity(rarity, ascensionLevel));
}

export function applyAscensionToStatValue(
  value: number | null | undefined,
  rarity: number | null | undefined,
  ascensionLevel: number,
  rules?: ChampionAscensionRules | null,
  kind: "attack" | "health" = "attack"
) {
  if (value == null) return null;
  const multiplier = rules === undefined
    ? 1 + recordedAscensionStatBonus(rarity, ascensionLevel, kind)
    : rules?.rarity === rarity ? getAscensionEffects(rules, ascensionLevel)[kind === "attack" ? "attackMultiplier" : "healthMultiplier"] : 1;
  // Base combat stat × effective multiplier, then one integer rounding. This is
  // separate from prestige's nearest-ten display contract; see champion-combat-ascension.md.
  return Math.round(value * multiplier);
}

// The secondary rating curve on the signature panel is distinct from its
// displayed ability curve. Keys are stable game IDs, never database IDs.
const log200 = new Set(["cyclops", "ironfist", "juggernaut"]);
const split200 = new Set([
  "captainamerica_movie", "daredevil_netflix", "doc_ock", "gambit", "hulk_ragnarok",
  "karlmordo", "moonknight", "morningstar", "scarletwitch", "shehulk", "spiderman_movie",
  "ultron", "venomtheduck", "doombot_cosmic", "doombot_mutant", "doombot_mystic",
  "doombot_science", "doombot_skill", "doombot_tech",
]);
const power99 = new Set([
  "annihilus", "beast", "blackpanther_cw", "blackwidow_timely", "cable", "captainmarvel_movie",
  "darkhawk", "doctordoom", "guillotine_2099", "jeangrey_current", "maestro_trophy",
  "mistersinister", "nicominoru", "nightthrasher", "nova", "omegared", "punisher", "ronin",
  "maker", "thor_ragnarok", "spiderman_pavitr", "jjj_spiderslayer", "starlord_stellar", "mbaku",
  "wave", "hobgoblin_philurich", "spiderman_noir", "green_goblin_stellar", "colossus_aoa",
  "ghostrider_reyes", "humantorch_victorious", "invisiblewoman_victorious",
  "mrfantastic_victorious", "thing_victorious",
]);

function powerCurve(max: number, exponent: number) {
  return Array.from({ length: max }, (_, i) =>
    (Math.pow(i + 1, exponent) - 1) / (Math.pow(max, exponent) - 1));
}

const logarithmic200 = Array.from({ length: 200 }, (_, i) => Math.log(i + 1) / Math.log(200));
const splitCurve = powerCurve(200, 0.535);
const power65Curve = powerCurve(200, 0.65);
const standardCurve = powerCurve(200, 0.66);
const shortCurve = powerCurve(99, 0.66);
// Kitty's measured low-rarity progression blends both shapes (see docs/champion-prestige.md).
const kittyCurve = shortCurve.map((factor, i) => 0.892 * factor + 0.108 * Math.log(i + 1) / Math.log(99));

function signatureCurve(rarity: number, gameId: string | null | undefined, precise: boolean): readonly number[] | undefined {
  if (gameId && rarity >= 5 && rarity <= 7) {
    if (log200.has(gameId)) return logarithmic200;
    if (split200.has(gameId)) return splitCurve;
    if (gameId === "domino" || gameId === "ironman_movie") return power65Curve;
    // The historical table was fitted to rounded samples. With the source
    // endpoints available, use the actual curve87_200 exponent instead.
    if (precise) return standardCurve;
  }
  if (gameId && rarity >= 2 && rarity <= 4) {
    if (gameId === "kittypryde") return kittyCurve;
    if (power99.has(gameId)) return shortCurve;
  }
  return MCOC_PRESTIGE_RARITY_CURVES[rarity as keyof typeof MCOC_PRESTIGE_RARITY_CURVES];
}

// Older imports can lack sig 1. Only use the sig 20 anchor when it is
// bracketed by this rank's unawakened and max values. Other historical
// intermediate rows can be stale or even belong to a different tier.
export const prestigeProjectionSigs = [0, 1, 20, 99, 200];
export const prestigeProjectionSelect = {
  championId: true, rarity: true, rank: true, sig: true, prestige: true, ratingSum: true,
  champion: { select: { gameId: true } },
} as const;

function baseProjection(data: McocPrestigeEndpoint[], stat: McocPrestigeStat, gameId?: string | null) {
  const maxSig = maxSigForRarity(stat.rarity);
  const rows = data.filter(row => row.rarity === stat.rarity && row.rank === stat.rank);
  const at = (sig: number) => rows.find(row => row.sig === sig);
  const base = at(0)?.prestige ?? stat.prestige ?? null;
  const firstRow = at(1);
  const maxRow = at(maxSig);
  const max = maxRow?.prestige;
  // Some legacy 2-star rows contain a complete 7-star build instead.
  // Never publish that value for a 99-sig tier.
  if (maxSig === 99 && at(200) != null && (max == null || (base != null && max < base))) {
    return () => null;
  }
  // Interpolate only a matched pair of component totals. Preserve the observed
  // endpoints themselves, including values that round down at a five.
  const low = firstRow?.ratingSum;
  const high = maxRow?.ratingSum;
  const precise = low != null && high != null && high > low &&
    firstRow != null && max != null && Math.abs(firstRow.prestige - low) <= 5 && Math.abs(max - high) <= 5;
  const curve = signatureCurve(stat.rarity ?? 0, gameId ?? rows[0]?.champion?.gameId, precise);
  let first = firstRow?.prestige;
  if (first == null && base != null && max != null && max > base) {
    const sample = at(20)?.prestige;
    const weight = curve?.[19];
    if (sample != null && sample > base && sample < max && weight != null && weight < 1) {
      first = Math.max(base, Math.round((sample - max * weight) / (1 - weight)));
    }
  }

  return (sig: number, forTeam = false) => {
    // Strongest Team still has class and synergy bonuses to apply. Keep the
    // component totals here, preserving the game's endpoints for prestige.
    if (forTeam && base != null) {
      const unawakened = at(0)?.ratingSum;
      if (sig === 0 && unawakened != null && unawakened > 0 && Math.abs(unawakened - base) <= 5) return unawakened;
      if (precise && sig === 1) return low;
      if (precise && sig === maxSig) return high;
    }
    if (base == null || sig === 0) return base;
    if (sig === maxSig && max != null && max >= (first ?? base)) return max;
    if (first == null) return base;
    if (sig === 1 || max == null || max <= first) return first;
    const factor = curve?.[sig - 1];
    if (factor == null) return first;
    if (!precise) return Math.round(first + (max - first) * factor);
    return Math.max(first, Math.min(max, Math.round(low + (high - low) * factor)));
  };
}

export function calculateMcocPrestige(
  prestigeData: McocPrestigeEndpoint[],
  stat: McocPrestigeStat | undefined,
  sigLevel: number,
  gameId?: string | null
) {
  if (!stat?.rarity) return stat?.prestige ?? null;
  return baseProjection(prestigeData, stat, gameId)(clampSigForRarity(sigLevel, stat.rarity));
}

export function projectMcocPrestige({
  gameId,
  prestigeData,
  stat,
  sigLevel,
  ascensionLevel = 0,
}: {
  gameId?: string | null;
  prestigeData: McocPrestigeEndpoint[];
  stat: McocPrestigeStat | undefined;
  sigLevel: number;
  ascensionLevel?: number;
}) {
  const basePrestige = calculateMcocPrestige(prestigeData, stat, sigLevel, gameId);
  return applyAscensionToPrestige(basePrestige, stat?.rarity, ascensionLevel);
}

export function createMcocPrestigeProjector(prestigeData: Array<McocPrestigeEndpoint & { championId: number }>) {
  const rowsByChampionTier = new Map<string, McocPrestigeEndpoint[]>();

  for (const row of prestigeData) {
    const key = prestigeLookupKey(row.championId, row.rarity, row.rank);
    const rows = rowsByChampionTier.get(key) ?? [];
    rows.push(row);
    rowsByChampionTier.set(key, rows);
  }

  return {
    projectTeamRating({ championId, rarity, rank, sigLevel, ascensionLevel = 0 }: McocPrestigeLookupInput) {
      const rows = rowsByChampionTier.get(prestigeLookupKey(championId, rarity, rank)) ?? [];
      const project = baseProjection(rows, { rarity, rank, prestige: null });
      return (project(clampSigForRarity(sigLevel, rarity), true) ?? 0)
        * ascensionPrestigeMultiplierForRarity(rarity, ascensionLevel);
    },
    project({
      championId,
      rarity,
      rank,
      sigLevel,
      ascensionLevel = 0,
      fallbackPrestige = null,
    }: McocPrestigeLookupInput) {
      return projectMcocPrestige({
        prestigeData: rowsByChampionTier.get(prestigeLookupKey(championId, rarity, rank)) ?? [],
        stat: { rarity, rank, prestige: fallbackPrestige },
        sigLevel,
        ascensionLevel,
      }) ?? 0;
    },
  };
}

function prestigeLookupKey(championId: number, rarity: number, rank: number) {
  return `${championId}:${rarity}:${rank}`;
}

/**
 * Expands an ascension-free prestige curve. Returned points are base
 * ascensionLevel=0 values; apply ascension with projectMcocPrestigeFromCurve.
 */
export function expandMcocPrestigeCurve({
  gameId,
  prestigeData,
  stat,
}: {
  gameId?: string | null;
  prestigeData: McocPrestigeEndpoint[];
  stat: McocPrestigeStat;
}): McocPrestigePoint[] {
  const maxSig = maxSigForRarity(stat.rarity);
  const points: McocPrestigePoint[] = [];
  const project = baseProjection(prestigeData, stat, gameId);
  for (let sig = 0; sig <= maxSig; sig++) {
    const prestige = project(sig);
    if (prestige != null) points.push({ sig, prestige });
  }

  return points;
}

/**
 * Projects prestige from an ascension-free curve. The curve must contain base
 * prestige values only; ascension is applied exactly once here.
 */
export function projectMcocPrestigeFromCurve({
  curve,
  sigLevel,
  rarity,
  ascensionLevel = 0,
}: {
  curve: McocPrestigePoint[];
  sigLevel: number;
  rarity: number | null | undefined;
  ascensionLevel?: number;
}) {
  const sig = clampSigForRarity(sigLevel, rarity);
  const point = curve.find(p => p.sig === sig);
  const basePrestige = point?.prestige ?? null;
  return applyAscensionToPrestige(basePrestige, rarity, ascensionLevel);
}
