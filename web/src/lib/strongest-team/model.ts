import type { ProfileRosterEntry } from "@/app/profile/roster/types";
import data from "@cerebro/core/data/team-ratings/ratings.json";
import type { Ranks } from "./settings";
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

export type Candidate = {
  entry: ProfileRosterEntry;
  tier: string;
  tags: string[];
  hp: number | null;
  attack: number | null;
  missingTier: boolean;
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
    if (entry.isUnowned || champion.isPlayable === false || !champion.gameId ||
        (stars !== 6 && stars !== 7) || rank < 1 || rank >= stars || seen.has(tier)) continue;
    const recorded = powerRating && powerRating > 0 ? powerRating : null;
    const solo = edits[id] ?? recorded;
    const hasStats = stats?.[0] > 0 && stats[1] > 0;
    if (!hasStats && !solo && !(prestige[id] > 0)) continue;
    seen.add(tier);
    const collective = ranks[champion.class] ?? 0;
    const [, healthBoost, attackBoost] = boosts.findLast(([start]) => start <= collective) ?? boosts[0];
    const factor = stars === 6 ? 122 : 108;
    const base = (n: number) => Math.ceil((n * factor ** ascensionLevel) / 100 ** ascensionLevel);
    const baseHp = hasStats ? base(stats[0]) : 0,
      baseAtk = hasStats ? base(stats[1]) : 0;
    const hp = hasStats ? Math.ceil((baseHp * (100 + healthBoost)) / 100) : null,
      attack = hasStats ? Math.ceil((baseAtk * (100 + attackBoost)) / 100) : null;
    // Prestige includes ascension and signature. Only add the Collective delta when PI is missing.
    const fallback = (prestige[id] > 0 ? prestige[id] : baseHp + baseAtk) +
      (hp ?? 0) + (attack ?? 0) - baseHp - baseAtk;
    pool.push({
      entry,
      tier,
      tags: hero?.tags ?? [champion.gameId],
      missingTier: !hero,
      hp,
      attack,
      solo: solo ?? fallback,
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
  if (!health && !attack) return 0;
  if (hero.hp == null || hero.attack == null) return null;
  const scaled = (value: number, weight: number) =>
    Math.ceil(Math.fround(value * Math.fround(+weight.toFixed(6))));
  return scaled(hero.hp, health) + scaled(hero.attack, attack);
}
