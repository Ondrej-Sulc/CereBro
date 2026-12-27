import type { ProfileRosterEntry } from "@/app/profile/roster/types";
import data from "@cerebro/core/data/team-ratings/ratings.json";
import type { Ranks } from "./settings";
import { roundPrestigeToGameDisplay } from "../mcoc-prestige";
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
  rawSolo: number;
  solo: number;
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
// The leaderboard excludes masteries and boosts. Never substitute a roster screenshot's
// powerRating for the signature-adjusted rating.
export function candidates(rows: ProfileRosterEntry[], prestige: Ratings, ranks: Ranks = {}) {
  const pool: Candidate[] = [];
  const seen = new Set<string>();
  for (const entry of rows) {
    const { id, champion, stars, rank, ascensionLevel } = entry;
    const tier = champion.gameId + "_t" + stars;
    const hero = tiers[tier],
      stats = hero?.stats[rank];
    if (entry.isUnowned || champion.isPlayable === false || !champion.gameId ||
        (stars !== 6 && stars !== 7) || rank < 1 || rank >= stars || seen.has(tier)) continue;
    const solo = prestige[id];
    if (!Number.isFinite(solo) || solo <= 0) continue;
    const hasStats = stats?.[0] > 0 && stats[1] > 0;
    seen.add(tier);
    const collective = ranks[champion.class] ?? 0;
    const [, healthBoost, attackBoost] = boosts.findLast(([start]) => start <= collective) ?? boosts[0];
    const factor = stars === 6 ? 122 : 108;
    const base = (n: number) => Math.ceil((n * factor ** ascensionLevel) / 100 ** ascensionLevel);
    const baseHp = hasStats ? base(stats[0]) : 0,
      baseAtk = hasStats ? base(stats[1]) : 0;
    const hp = hasStats ? Math.ceil((baseHp * (100 + healthBoost)) / 100) : null,
      attack = hasStats ? Math.ceil((baseAtk * (100 + attackBoost)) / 100) : null;
    // Estimate the signature-adjusted split from this rank's health/attack mix.
    // Both sides of the ratio already include ascension, as does the input rating.
    const rawSolo = hp != null && attack != null
      ? solo * ((hp + attack) / (baseHp + baseAtk)) : solo;
    pool.push({
      entry,
      tier,
      tags: hero?.tags ?? [champion.gameId],
      missingTier: !hero,
      hp,
      attack,
      rawSolo,
      solo: roundPrestigeToGameDisplay(rawSolo),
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
