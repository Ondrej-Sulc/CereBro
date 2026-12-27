import type { ProfileRosterEntry } from "@/app/profile/roster/types";
import schedule from "./collectives.json";
import { classList, type Ranks } from "./settings";

const observed: Record<number, number | null> = schedule.pointsToReach;
const inferred: Record<number, number> = schedule.inferred;
const ownership: Record<number, number> = schedule.ownership;
const rankBonus: Record<number, number[]> = schedule.rankBonusFromRankOne;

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
