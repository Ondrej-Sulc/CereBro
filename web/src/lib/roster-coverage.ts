import type { ProfileRosterEntry } from "@/app/profile/roster/types";
import { readAbilitySource, EFFECT_DIRECTION_LABELS } from "@cerebro/core/domain/ability-source";
import { formatGameText } from "@cerebro/core/domain/champion-ability-text/renderer";
import { getGameEffectColors, projectResistanceLinks, summarizeChampionKitSource } from "./champion-kit";
import { isSoloAttackSource } from "./solo-attack-source";
import type { RosterFilterIndex } from "./roster-filtering";

const commonImmunities = new Set([
  "Bleed", "Poison", "Shock", "Incinerate", "Coldsnap", "Frostbite", "Rupture",
  "Degeneration", "Stun", "Armor Break", "Nullify", "Stagger", "Fate Seal", "Slow",
]);

type Kind = "category" | "immunity" | "resistance" | "ability";
type Source = { name: string; signature: boolean };
type ChampionKit = { copies: ProfileRosterEntry[]; sources: Source[]; availableStars: readonly number[] };
type Check = {
  key: string;
  kind: Kind;
  name: string;
  label: string;
  iconUrl?: string | null;
  color?: string;
  kits: ChampionKit[];
};

export type CoverageIndex = { checks: Check[]; owned: ProfileRosterEntry[] };
export type CoverageScope = { stars: number; rank: number };
export type CoveragePick = { entry: ProfileRosterEntry; source: string; reason?: string };
export type CoverageRow = Omit<Check, "kits"> & { matches: CoveragePick[]; alternatives: CoveragePick[] };

const byBuild = (a: ProfileRosterEntry, b: ProfileRosterEntry) =>
  b.stars - a.stars || b.rank - a.rank || b.sigLevel - a.sigLevel || a.champion.name.localeCompare(b.champion.name);

// The roster and catalog share champion definitions. Project each kit just once,
// retaining all owned copies until the rank and signature checks are applied.
export function indexCoverage(index: RosterFilterIndex<ProfileRosterEntry>): CoverageIndex {
  const checks = new Map<string, Check>();
  const champions = new Map<number, { copies: ProfileRosterEntry[]; availableStars: readonly number[] }>();
  const owned: ProfileRosterEntry[] = [];
  for (const { entry, unownedRarities } of index.base([], true)) {
    if (entry.champion.isPlayable === false) continue;
    if (!entry.isUnowned) owned.push(entry);
    const group = champions.get(entry.championId) ?? { copies: [], availableStars: unownedRarities };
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
      if (!isSoloAttackSource(condition)) continue;
      const name = link.ability.name.trim();
      if (!name) continue;
      const source = { name, signature: summarizeChampionKitSource(condition) === "Signature ability" };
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
  return { checks: [...checks.values()], owned };
}

export function inScope(entry: ProfileRosterEntry, scope: CoverageScope) {
  return entry.stars >= scope.stars && entry.rank >= scope.rank;
}

function coverageRow({ kits, ...check }: Check, scope: CoverageScope): CoverageRow {
  const matches: CoveragePick[] = [];
  const alternatives: CoveragePick[] = [];
  for (const { copies, availableStars, sources } of kits) {
    const source = sources.find(s => !s.signature) ?? sources[0];
    const unlocked = (entry: ProfileRosterEntry) => !source.signature || entry.isAwakened;
    const best = copies.find(entry => !entry.isUnowned && inScope(entry, scope) && unlocked(entry));
    if (best) {
      matches.push({ entry: best, source: source.name });
      continue;
    }
    const entry = copies.find(copy => inScope(copy, scope)) ?? copies[0];
    if (entry.isUnowned && !availableStars.some(stars => stars >= scope.stars)) continue;
    const reasons = entry.isUnowned ? ["Not owned"] :
      entry.stars < scope.stars ? ["Below rarity"] : entry.rank < scope.rank ? ["Below rank"] : [];
    if (!unlocked(entry)) reasons.push("Needs awakening");
    alternatives.push({ entry, source: source.name, reason: reasons.join(" · ") });
  }
  const sort = (a: CoveragePick, b: CoveragePick) => byBuild(a.entry, b.entry);
  return { ...check, matches: matches.sort(sort), alternatives: alternatives.sort(sort) };
}

function normalizeSearch(value: string) {
  return value.toLowerCase().replace(/[- ]+/g, " ").trim()
    .replace(/\b(?:immune|immunities)\b/g, "immunity")
    .replace(/\b(?:resist|resistant|resistances)\b/g, "resistance")
    .replace(/\bevasion\b/g, "evade")
    .replace(/\bauto block\b/g, "autoblock");
}

export function rosterCoverage(index: CoverageIndex, scope: CoverageScope, search: string) {
  const query = normalizeSearch(search);
  const terms = query.split(/\s+/).filter(Boolean);
  return index.checks.filter(check => {
    if (!terms.length) return check.kind === "category" || (check.kind === "immunity" && commonImmunities.has(check.name));
    const text = normalizeSearch(check.label + " " + check.kind);
    return terms.every(term => text.includes(term));
  }).map(check => coverageRow(check, scope))
    .sort((a, b) => {
      if (query) {
        const exact = (row: CoverageRow) => normalizeSearch(row.name) === query || normalizeSearch(row.label) === query;
        const priority = Number(exact(b)) - Number(exact(a));
        if (priority) return priority;
      }
      return a.matches.length - b.matches.length || a.label.localeCompare(b.label);
    });
}
