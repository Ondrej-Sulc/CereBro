import type { ProfileRosterEntry } from "@/app/profile/roster/types";
import { readAbilitySource, EFFECT_DIRECTION_LABELS } from "@cerebro/core/domain/ability-source";
import { resistanceLabel } from "@cerebro/core/domain/champion-resistance";
import { formatGameText } from "@cerebro/core/domain/champion-ability-text/renderer";
import { getGameEffectColors, projectResistanceLinks, summarizeChampionKitSource } from "./champion-kit";
import { getMaxRank } from "./championHelper";
import { isSoloAttackSource } from "./solo-attack-source";
import type { RosterFilterIndex } from "./roster-filtering";

// Catalog breadth is a proxy for relevance, not a measure of encounter frequency.
// Apply it to the existing general-purpose shortlist, not every effect in the game.
export const minCoveragePicks = 5;
export const minInflicters = 10;
const overviewImmunities = new Set([
  "Bleed", "Poison", "Shock", "Incinerate", "Coldsnap", "Frostbite", "Rupture",
  "Degeneration", "Stun", "Armor Break", "Nullify", "Stagger", "Fate Seal", "Slow",
]);

type Kind = "category" | "immunity" | "resistance" | "ability";
type Source = { name: string; activation: string; signature: boolean; reduction?: string };
type Builds = { copies: ProfileRosterEntry[]; availableStars: readonly number[] };
type ChampionKit = Builds & { sources: Source[] };
type Check = {
  key: string;
  kind: Kind;
  name: string;
  label: string;
  iconUrl?: string | null;
  color?: string;
  inflicters?: number;
  kits: ChampionKit[];
};

export type CoverageIndex = { checks: Check[]; owned: ProfileRosterEntry[] };
export type CoverageScope = { stars: number; rank: number };
export type CoveragePick = { entry: ProfileRosterEntry; source: string; activation?: string; reason?: string };
export type CoverageRow = Omit<Check, "kits"> & {
  matches: CoveragePick[];
  alternatives: CoveragePick[];
  eligible: number;
  /** Share of distinct eligible champions ready now. Null means no build could qualify. */
  coverage: number | null;
  relevance: "core" | "situational" | "lookup";
};

export function formatCoverage(share: number | null) {
  if (share === null) return "N/A";
  const percent = share * 100;
  // Keep small gains visible and reserve 100% for a complete set.
  if (percent > 0 && percent < 1) return percent.toFixed(1) + "%";
  if (percent >= 99.5 && percent < 100) return ">99%";
  return Math.round(percent) + "%";
}

export const byBuild = (a: ProfileRosterEntry, b: ProfileRosterEntry) =>
  b.stars - a.stars || b.rank - a.rank || b.sigLevel - a.sigLevel || a.champion.name.localeCompare(b.champion.name);

// The roster and catalog share champion definitions. Project each kit just once,
// retaining all owned copies until the rank and signature checks are applied.
export function indexCoverage(index: RosterFilterIndex<ProfileRosterEntry>): CoverageIndex {
  const checks = new Map<string, Check>();
  const threats = new Map<string, Set<number>>();
  const champions = new Map<number, Builds>();
  const owned: ProfileRosterEntry[] = [];
  // Passing all rarities also includes obtainable copies of champions already owned.
  for (const { entry, unownedRarities } of index.base([1, 2, 3, 4, 5, 6, 7], true)) {
    if (entry.champion.isPlayable === false) continue;
    const group: Builds = champions.get(entry.championId) ?? { copies: [], availableStars: [] };
    if (entry.isUnowned) group.availableStars = unownedRarities;
    else owned.push(entry);
    group.copies.push(entry);
    champions.set(entry.championId, group);
  }

  for (const group of champions.values()) {
    const [first] = group.copies.sort(byBuild);
    const memberships = new Map<string, ChampionKit>();
    for (const link of projectResistanceLinks(first.champion.abilities ?? [])) {
      if (link.synergyChampions?.length) continue;
      const metadata = readAbilitySource(link);
      const condition = formatGameText(metadata.condition).replaceAll("_", " ").trim();
      const name = link.ability.name.trim();
      if (!name) continue;
      // Defender-only effects can be threats even though they are not solo attack counters.
      if (link.type === "ABILITY" && metadata.effectDirection === "INFLICT" && !/\bsynerg(?:y|ies)\b/i.test(condition)) {
        const ids = threats.get(name) ?? new Set<number>();
        ids.add(first.championId);
        threats.set(name, ids);
      }
      if (!isSoloAttackSource(condition)) continue;
      const activation = summarizeChampionKitSource(condition);
      const source = { name, activation, signature: activation === "Signature ability",
        reduction: link.resistance && resistanceLabel(link.resistance) };
      function add(kind: Kind, effect: string, label: string) {
        const key = kind + ":" + label;
        let kit = memberships.get(key);
        if (!kit) {
          const check: Check = checks.get(key) ?? {
            key, kind, name: effect, label, kits: [],
            ...(kind === "category" ? {} : {
              iconUrl: link.ability.iconUrl,
              color: getGameEffectColors(link.ability.gameGlossaryTerm?.raw).color,
            }),
          };
          kit = { ...group, sources: [] };
          check.kits.push(kit);
          checks.set(key, check);
          memberships.set(key, kit);
        }
        kit.sources.push(source);
      }
      if (link.type === "IMMUNITY") add("immunity", name, name + " immunity");
      if (link.type === "RESISTANCE") add("resistance", name, name + " resistance");
      if (link.type === "ABILITY") {
        const direction = metadata.effectDirection;
        add("ability", name, direction === "UNKNOWN" ? name : EFFECT_DIRECTION_LABELS[direction] + " " + name);
        for (const category of link.ability.categories) add("category", category.name, category.name);
      }
    }
  }
  for (const check of checks.values()) {
    if (check.kind === "immunity") check.inflicters = threats.get(check.name)?.size ?? 0;
  }
  return { checks: [...checks.values()], owned };
}

export function inScope(entry: ProfileRosterEntry, scope: CoverageScope) {
  return entry.stars >= scope.stars && entry.rank >= scope.rank;
}

// Only suggest collecting another rarity when none of the owned copies can
// reach the requested build. The roster index uses stars=0 for catalog entries.
export function feasibleCopies(kit: ChampionKit, scope: CoverageScope, source: Source) {
  const eligible = (stars: number) => stars >= scope.stars && getMaxRank(stars) >= scope.rank
    && (!source.signature || stars > 1);
  const owned = kit.copies.filter(copy => !copy.isUnowned && eligible(copy.stars));
  if (owned.length) return owned;
  const target = kit.copies.find(copy => copy.isUnowned);
  const stars = Math.max(...kit.availableStars);
  return target && eligible(stars) ? [{ ...target, stars }] : [];
}

function coverageRow({ kits, ...check }: Check, scope: CoverageScope): CoverageRow {
  const matches: CoveragePick[] = [];
  const alternatives: CoveragePick[] = [];
  let eligible = 0;
  for (const kit of kits) {
    const { copies, sources } = kit;
    const source = sources.find(s => !s.signature) ?? sources[0];
    const unlocked = (entry: ProfileRosterEntry) => !source.signature || entry.isAwakened;
    const best = copies.find(entry => !entry.isUnowned && inScope(entry, scope) && unlocked(entry));
    if (best) {
      eligible++;
      matches.push({ entry: best, source: source.name, activation: source.activation });
      continue;
    }
    const candidates = feasibleCopies(kit, scope, source);
    if (candidates.length) eligible++;
    const entry = candidates.find(copy => inScope(copy, scope))
      ?? candidates.find(unlocked) ?? candidates[0] ?? copies[0];
    if (entry.isUnowned && !candidates.length) continue;
    const reasons = entry.isUnowned ? [`${entry.stars}★ not owned`] :
      entry.stars < scope.stars ? ["Below rarity"] :
      getMaxRank(entry.stars) < scope.rank ? ["Rank cap below filter"] :
      entry.rank < scope.rank ? ["Raise to R" + scope.rank] : [];
    if (!unlocked(entry) && entry.stars === 1) continue;
    if (!unlocked(entry)) reasons.push("Needs awakening");
    alternatives.push({ entry, source: source.name, activation: source.activation, reason: reasons.join(" · ") });
  }
  const sort = (a: CoveragePick, b: CoveragePick) => byBuild(a.entry, b.entry);
  const core = eligible >= minCoveragePicks && (check.kind === "category" ||
    (check.kind === "immunity" && overviewImmunities.has(check.name) && (check.inflicters ?? 0) >= minInflicters));
  const relevance = check.kind === "ability" || check.kind === "resistance" ? "lookup" : core ? "core" : "situational";
  const coverage = eligible ? matches.length / eligible : null;
  return { ...check, eligible, coverage, relevance, matches: matches.sort(sort), alternatives: alternatives.sort(sort) };
}

export function normalizeSearch(value: string) {
  return value.toLowerCase().replace(/[- ]+/g, " ").trim()
    .replace(/\b(?:immune|immunities)\b/g, "immunity")
    .replace(/\b(?:resist|resistant|resistances)\b/g, "resistance")
    .replace(/\bevasion\b/g, "evade")
    .replace(/\bauto block\b/g, "autoblock");
}

export function rosterCoverage(index: CoverageIndex, scope: CoverageScope, search: string, view: "core" | "situational" = "core") {
  const query = normalizeSearch(search);
  const terms = query.split(/\s+/).filter(Boolean);
  return index.checks.filter(check => {
    if (!terms.length) return check.kind === "category" || (check.kind === "immunity"
      && (view === "situational" || overviewImmunities.has(check.name)));
    const text = normalizeSearch(check.label + " " + check.kind);
    return terms.every(term => text.includes(term));
  }).map(check => coverageRow(check, scope))
    .filter(row => query || row.relevance === view)
    .sort((a, b) => {
      if (query) {
        const exact = (row: CoverageRow) => normalizeSearch(row.name) === query || normalizeSearch(row.label) === query;
        const priority = Number(exact(b)) - Number(exact(a));
        if (priority) return priority;
      }
      // Compare unrounded shares. When both are gaps, show the wider pool first.
      return (a.coverage ?? 2) - (b.coverage ?? 2) || b.eligible - a.eligible || a.label.localeCompare(b.label);
    });
}
