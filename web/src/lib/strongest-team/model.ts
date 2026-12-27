import type { ProfileRosterEntry } from "@/app/profile/roster/types";
import { recruitFamilies } from "@cerebro/core/domain/champion-recruits";
import data from "./ratings.json";
import schedule from "./collectives.json";
import { classList, type Ranks } from "./settings";
export { classList, type Ranks } from "./settings";

type Tier = { stats: Record<number, number[]>; tags: string[] };
type Rule = {
  id: string;
  name: string;
  owners: string[];
  partners: string[];
  targets: string[];
  unique: boolean;
  parts: [string[], number, number][];
};
const tiers: Record<string, Tier> = data.tiers;
export const rules = data.rules as unknown as Rule[];
export type Ratings = Record<string, number>;
const observed: Record<number, number | null> = schedule.pointsToReach;
const inferred: Ratings = schedule.inferred;
const ownership: Ratings = schedule.ownership;
const rankBonus: Record<number, number[]> = schedule.rankBonusFromRankOne;

// Permanent class points already include these champions. The temporal event
// also required Service Records, so roster ownership cannot predict its rank.
export function recruitProgress(rows: ProfileRosterEntry[]) {
  const owned = new Set<string>();
  for (const { champion, stars, isUnowned } of rows) {
    if (isUnowned || stars !== 2 || champion.isPlayable === false || !champion.gameId) continue;
    if (champion.tags?.some((tag) => tag.name === "Recruit")) owned.add(champion.gameId);
  }
  const families = recruitFamilies.map(({ name, gameIds }) => ({
    name,
    classes: classList.filter((cls) => owned.has(gameIds[cls])),
  }));
  return {
    families,
    count: families.reduce((total, family) => total + family.classes.length, 0),
    total: families.length * classList.length,
    classPointsPerRecruit: ownership[2],
  };
}

// Each champion contributes once, using the highest owned rarity across the full profile.
export function collectivePoints(rows: ProfileRosterEntry[]) {
  const best = new Map<number, ProfileRosterEntry>();
  for (const entry of rows) {
    if (entry.isUnowned || entry.champion.isPlayable === false || !ownership[entry.stars]) continue;
    if ((best.get(entry.championId)?.stars ?? 0) < entry.stars) best.set(entry.championId, entry);
  }
  const totals: Ranks = {};
  for (const { stars, rank, champion, ascensionLevel, sigLevel } of best.values()) {
    const points = ownership[stars] + (rankBonus[stars]?.[rank - 1] ?? 0);
    const { signatureCap, pointsPerSignatureLevel, ascensionBonusFromZero } = schedule.sevenStar;
    const extra =
      stars === 7
        ? Math.max(0, Math.min(sigLevel || 0, signatureCap)) * pointsPerSignatureLevel +
          (ascensionBonusFromZero[ascensionLevel] ?? 0)
        : 0;
    totals[champion.class] = (totals[champion.class] ?? 0) + points + extra;
  }
  return totals;
}

export function estimateRank(points: number) {
  let rank = 1,
    min = 1,
    max = 25;
  for (let i = 2; i <= 25; i++) {
    const target = observed[i];
    if (points >= (target ?? inferred[i])) rank = i;
    if (target == null) continue;
    if (points >= target) min = i;
    else {
      max = i - 1;
      break;
    }
  }
  return { rank, min, max, estimated: min !== max };
}

export function classRanks(totals: Ranks, overrides: Ranks, locked: boolean): Ranks {
  return Object.fromEntries(
    classList.map((cls) => [cls, locked ? 0 : (overrides[cls] ?? estimateRank(totals[cls] ?? 0).rank)]),
  );
}

export type Candidate = {
  entry: ProfileRosterEntry;
  tier: string;
  tags: string[];
  hp: number;
  attack: number;
  solo: number;
  source: "entered" | "roster" | "estimated";
};

// Collective and ascension affect the two base components before each synergy is rounded.
const boosts = [
  [0, 0, 0],
  [1, 3, 0],
  [2, 3, 3],
  [6, 6, 3],
  [7, 6, 6],
  [11, 12, 6],
  [14, 18, 12],
  [16, 18, 18],
  [21, 24, 18],
];
export function candidates(rows: ProfileRosterEntry[], prestige: Ratings, ranks: Ranks, edits: Ratings) {
  const pool: Candidate[] = [];
  const seen = new Set<string>();
  for (const entry of rows) {
    const { id, champion, stars, rank, ascensionLevel, powerRating } = entry;
    const tier = champion.gameId + "_t" + stars;
    const hero = tiers[tier],
      stats = hero?.stats[rank];
    if (entry.isUnowned || champion.isPlayable === false || !stats || seen.has(tier)) continue;
    seen.add(tier);
    const collective = ranks[champion.class] ?? 0;
    const [, healthBoost, attackBoost] = boosts.findLast(([start]) => start <= collective) ?? boosts[0];
    const factor = stars === 6 ? 122 : 108;
    const base = (n: number) => Math.ceil((n * factor ** ascensionLevel) / 100 ** ascensionLevel);
    const baseHp = base(stats[0]),
      baseAtk = base(stats[1]);
    const hp = Math.ceil((baseHp * (100 + healthBoost)) / 100),
      attack = Math.ceil((baseAtk * (100 + attackBoost)) / 100);
    // Prestige includes ascension and signature. Only add the Collective delta when PI is missing.
    const fallback = (prestige[id] > 0 ? prestige[id] : baseHp + baseAtk) + hp + attack - baseHp - baseAtk;
    const recorded = powerRating && powerRating > 0 ? powerRating : null;
    pool.push({
      entry,
      tier,
      tags: hero.tags,
      hp,
      attack,
      solo: edits[id] ?? recorded ?? fallback,
      source: edits[id] != null ? "entered" : recorded ? "roster" : "estimated",
    });
  }
  return pool.sort((a, b) => b.solo - a.solo || a.tier.localeCompare(b.tier));
}

export function bonus(hero: Candidate, rule: Rule) {
  const matches = (tags: string[]) => !tags.length || tags.some((tag) => hero.tags.includes(tag));
  if (!matches(rule.targets)) return 0;
  let health = 0,
    attack = 0;
  for (const [tags, h, a] of rule.parts)
    if (matches(tags)) {
      health += h;
      attack += a;
    }
  const scaled = (value: number, weight: number) =>
    Math.ceil(Math.fround(value * Math.fround(+weight.toFixed(6))));
  return scaled(hero.hp, health) + scaled(hero.attack, attack);
}
