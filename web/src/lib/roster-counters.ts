import { byBuild, inScope, normalizeSearch, type CoverageIndex, type CoverageScope } from "./roster-coverage";

export type Requirement = CoverageIndex["checks"][number];
type Source = Requirement["kits"][number]["sources"][number];
export type Counter = { entry: CoverageIndex["owned"][number]; sources: Map<string, Source> };

// A less rare awakened copy may be a player's only valid match. Keep every owned
// build until all requirements have been applied, then show one per champion.
export function indexCounters(index: CoverageIndex): Counter[] {
  const builds = new Map(index.owned.map(entry => [entry, new Map<string, Source>()]));
  for (const { key, kits } of index.checks) {
    for (const { copies, sources } of kits) {
      const standard = sources.find(s => !s.signature && s.activation === "Base kit")
        ?? sources.find(s => !s.signature);
      for (const copy of copies) {
        const source = standard ?? (copy.isAwakened && copy.stars > 1 ? sources[0] : undefined);
        if (source) builds.get(copy)?.set(key, source);
      }
    }
  }
  return Array.from(builds, ([entry, sources]) => ({ entry, sources }))
    .sort((a, b) => byBuild(a.entry, b.entry));
}

export function matchingCounters(builds: Counter[], scope: CoverageScope, requirements: Requirement[]) {
  const seen = new Set<number>();
  return builds.filter(({ entry, sources }) => {
    if (seen.has(entry.championId) || !inScope(entry, scope)) return false;
    if (!requirements.every(r => sources.has(r.key))) return false;
    seen.add(entry.championId);
    return true;
  });
}

const quickPicks = [
  "Bleed immunity", "Shock immunity", "Poison immunity", "Incinerate immunity",
  "Power Control (Opponent)", "Miss Counters", "Evasion Counters", "Auto-Block Counters",
  "Unstoppable Counters", "Regeneration Control (Opponent)",
];

export function counterOptions(checks: Requirement[], selected: Requirement[], query: string) {
  const q = normalizeSearch(query);
  const words = q.split(/\s+/).filter(Boolean);
  function priority(check: Requirement) {
    const label = normalizeSearch(check.label);
    if (q) return label === q ? -3 : normalizeSearch(check.name) === q ? -2 : label.startsWith(q) ? -1 : 0;
    const pos = quickPicks.indexOf(check.label);
    return pos < 0 ? quickPicks.length : pos;
  }
  return checks.filter(check => {
    if (selected.includes(check)) return false;
    const text = normalizeSearch(check.label + " " + check.kind);
    return words.every(word => text.includes(word));
  }).sort((a,b) => priority(a) - priority(b) || a.label.localeCompare(b.label));
}
