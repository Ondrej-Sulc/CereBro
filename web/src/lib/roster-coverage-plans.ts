import type { ProfileRosterEntry } from "@/app/profile/roster/types";
import { byBuild, feasibleCopies, type CoverageIndex, type CoverageRow, type CoverageScope } from "./roster-coverage";

type CoverageChange = {
  row: CoverageRow;
  source: string;
  needsAwakening: boolean;
};

type CoveragePlan = {
  entry: ProfileRosterEntry;
  targetRank: number;
  changes: CoverageChange[];
  gaps: number;
};

// Compare one build at a time. Never combine a low-star awakened copy with a
// higher-star rank, or give credit for another copy of an existing counter.
export function coveragePlans(index: CoverageIndex, overview: CoverageRow[], scope: CoverageScope) {
  const relevant = new Map(overview.filter(row => row.relevance === "core" && row.matches.length < 2).map(row => [row.key, row]));
  const plans = new Map<string, CoveragePlan>();
  for (const check of index.checks) {
    const row = relevant.get(check.key);
    if (!row) continue;
    for (const kit of check.kits) {
      const { copies, sources } = kit;
      if (row.matches[0]?.entry.championId === copies[0].championId) continue;
      const source = sources.find(s => !s.signature) ?? sources[0];
      for (const entry of feasibleCopies(kit, scope, source)) {
        const needsAwakening = source.signature && !entry.isAwakened;
        const plan: CoveragePlan = plans.get(entry.id) ?? {
          entry, targetRank: Math.max(scope.rank, entry.rank), changes: [], gaps: 0,
        };
        plan.changes.push({ row, source: source.name, needsAwakening });
        if (!row.matches.length) plan.gaps++;
        plans.set(entry.id, plan);
      }
    }
  }

  // Use upgrade count as a tie-breaker. Costs vary by rarity and rank.
  const steps = (plan: CoveragePlan) => plan.targetRank - plan.entry.rank
    + Number(plan.changes.some(change => change.needsAwakening));
  const ranked = [...plans.values()].sort((a, b) => b.gaps - a.gaps
    || b.changes.length - a.changes.length || steps(a) - steps(b) || byBuild(a.entry, b.entry));
  const unique = new Map<number, CoveragePlan>();
  for (const plan of ranked) {
    if (!unique.has(plan.entry.championId)) unique.set(plan.entry.championId, plan);
  }
  // Send only the proposed build and its impact, never the underlying roster or kit.
  const options = [...unique.values()].map(({ entry, targetRank, changes, gaps }) => {
    const { id, stars, rank, isUnowned, isAwakened, sigLevel, ascensionLevel, champion } = entry;
    const { name, slug, images, class: championClass } = champion;
    return {
      entry: { id, stars, rank, isUnowned, isAwakened, sigLevel, ascensionLevel,
        champion: { name, slug, images, class: championClass } },
      targetRank, gaps,
      changes: changes.map(({ row, source, needsAwakening }) => {
        const { key, kind, name, label, iconUrl, color, eligible } = row;
        return { row: { key, kind, name, label, iconUrl, color, eligible }, before: row.matches.length, source, needsAwakening };
      }),
    };
  });
  return { owned: options.filter(p => !p.entry.isUnowned), targets: options.filter(p => p.entry.isUnowned) };
}
