import type { ChampionClass } from "@prisma/client";
import { EFFECT_FORMS, EFFECT_DIRECTIONS } from "@cerebro/core/domain/ability-source";
import type { Champion } from "@/types/champion";
import type { ProfileRosterEntry } from "@/app/profile/roster/types";
import { getObtainableStarLevels, isChampionObtainableAs } from "./champion-obtainable";
import { getRosterAscensionLevel } from "./roster-ascension-filter";
import { ROSTER_ADD_STARS } from "./roster-add-defaults";
import { prepareRosterKit, matchesPreparedRosterKitFilters, type PreparedRosterKit, type RosterKitFilters, type RosterKitLink } from "./roster-kit";
import { matchesChampionScope, type ChampionScope } from "./champion-catalog-scope";
import { matchesQuestGateChampionFilter, type QuestGateChampionFilter } from "./game-quests/gate-champion-filter";

export type FacetCounts = Readonly<Record<string, number>>;
export type RosterFacetCounts = Record<"stars" | "ranks" | "ascension" | "classes" | "tags" | "abilities" | "categories" | "immunities" | "forms" | "directions", FacetCounts>;

export type RosterFiltersState = RosterKitFilters & {
  search: string;
  classes: ChampionClass[];
  stars: number[];
  ranks: number[];
  ascension: number[];
  ascensionEligible?: boolean;
  /** Catalog cards represent obtainable variants; scoped roster filters remain owned-only. */
  eligibilityIncludesUnowned?: boolean;
  tags: string[];
  tagLogic: "AND" | "OR";
  showUnowned: boolean;
  championScope?: ChampionScope;
  questGate?: QuestGateChampionFilter;
};

export type FilterableRosterEntry = Pick<ProfileRosterEntry, "id" | "championId" | "stars" | "rank" | "isAscended" | "ascensionLevel" | "isUnowned"> & {
  champion: {
    name: string;
    class: ChampionClass;
    isPlayable?: boolean;
    ascendableRarities?: number[];
    tags?: { name: string }[];
    abilities?: RosterKitLink[];
  };
};

function indexEntry<T extends FilterableRosterEntry>(
  entry: T, unownedRarities: readonly number[] = [], ascendableRarities = entry.champion.ascendableRarities,
  kits?: WeakMap<RosterKitLink[], PreparedRosterKit>,
) {
  const kit = prepareRosterKit(entry.champion.abilities ?? [], entry.stars || undefined, kits);
  return {
    entry, kit, unownedRarities, ascendableRarities: new Set(ascendableRarities ?? []),
    searchName: entry.champion.name.toLowerCase(),
    tags: new Set((entry.champion.tags ?? []).map(tag => tag.name)),
    abilities: new Set(kit.abilities.map(ability => ability.name)),
    categories: new Set(kit.abilities.flatMap(ability => ability.categories)),
    immunities: new Set(kit.protections.map(protection => protection.name)),
  };
}

/** Stable data preparation stays independent of search, sort and selected filters. */
export function createRosterFilterIndex(roster: ProfileRosterEntry[], champions: Champion[]): RosterFilterIndex<ProfileRosterEntry> {
  const catalog = new Map(champions.map(champion => [champion.id, champion]));
  const kits = new WeakMap<RosterKitLink[], PreparedRosterKit>();
  const owned = roster.map(entry => indexEntry(entry, [],
    entry.champion.ascendableRarities ?? catalog.get(entry.championId)?.ascendableRarities, kits));
  const ownedIds = new Set(roster.map(entry => entry.championId));
  const ownedStars = new Set(roster.map(entry => `${entry.championId}:${entry.stars}`));
  const unowned = champions.map(champion => indexEntry({
    id: `unowned-${champion.id}`, playerId: roster[0]?.playerId ?? "", championId: champion.id,
    stars: 0, rank: 0, sigLevel: 0, isAwakened: false, isAscended: false, ascensionLevel: 0,
    reservedForAttack: false, powerRating: 0, createdAt: new Date(), updatedAt: new Date(),
    champion: champion as unknown as ProfileRosterEntry["champion"], isUnowned: true,
  }, getObtainableStarLevels(champion).filter(rarity => !ownedStars.has(`${champion.id}:${rarity}`)), champion.ascendableRarities, kits));
  return {
    base(stars: number[], showUnowned: boolean) {
      if (!showUnowned) return owned;
      return [...owned, ...unowned.filter(({ entry }) => !stars.length
        ? !ownedIds.has(entry.championId)
        : stars.some(rarity => isChampionObtainableAs(entry.champion, rarity) && !ownedStars.has(`${entry.championId}:${rarity}`)))];
    },
  };
}

type IndexedEntry<T extends FilterableRosterEntry = FilterableRosterEntry> = ReturnType<typeof indexEntry<T>>;
export type RosterFilterIndex<T extends FilterableRosterEntry> = { base: (stars: number[], showUnowned: boolean) => IndexedEntry<T>[] };

/** Alliance and other owned-only views share the matcher without manufacturing catalog entries. */
export function createOwnedRosterFilterIndex<T extends FilterableRosterEntry>(entries: T[]): RosterFilterIndex<T> {
  const variants = new WeakMap<T["champion"], Map<number, IndexedEntry<T>>>();
  const indexed = entries.map(entry => {
    const rarities = variants.get(entry.champion) ?? new Map<number, IndexedEntry<T>>();
    const item = rarities.get(entry.stars) ?? indexEntry(entry);
    rarities.set(entry.stars, item);
    variants.set(entry.champion, rarities);
    return { ...item, entry };
  });
  return { base: () => indexed };
}
type BasicFacet = "classes" | "stars" | "ranks" | "ascension";

function matchesBasic(item: IndexedEntry, filters: RosterFiltersState, search: string, omit?: BasicFacet) {
  const entry = item.entry;
  return item.searchName.includes(search)
    && matchesQuestGateChampionFilter(entry.champion, filters.questGate)
    && matchesChampionScope(entry.champion, filters.championScope)
    && (!filters.ascensionEligible || !entry.isUnowned || filters.eligibilityIncludesUnowned)
    && (!filters.ascensionEligible || (entry.isUnowned
      ? item.unownedRarities.some(rarity => rarity === 7 && (!filters.stars.length || filters.stars.includes(rarity)) && item.ascendableRarities.has(rarity))
      : entry.stars === 7 && item.ascendableRarities.has(entry.stars)))
    && (omit === "classes" || !filters.classes.length || filters.classes.includes(entry.champion.class))
    && (omit === "stars" || !filters.stars.length || entry.isUnowned || filters.stars.includes(entry.stars))
    && (omit === "ranks" || !filters.ranks.length || (entry.isUnowned ? entry.champion.isPlayable !== false : filters.ranks.includes(entry.rank)))
    && (omit === "ascension" || !filters.ascension.length || (!(entry.isUnowned && entry.champion.isPlayable === false) && filters.ascension.includes(getRosterAscensionLevel(entry))));
}

function matchesTags(item: IndexedEntry, filters: RosterFiltersState) {
  return !filters.tags.length || (filters.tagLogic === "AND"
    ? filters.tags.every(tag => item.tags.has(tag))
    : filters.tags.some(tag => item.tags.has(tag)));
}

type KitFacetOption = [facet: "abilities" | "categories" | "immunities" | "forms" | "directions", value: string];

function singleKitSelection(filters: RosterKitFilters) {
  if (filters.abilities.length) return { facet: "abilities", value: filters.abilities[0], or: filters.abilityLogic === "OR" } as const;
  if (filters.categories.length) return { facet: "categories", value: filters.categories[0], or: filters.categoryLogic !== "AND" } as const;
  return { facet: "immunities", value: filters.immunities[0], or: filters.immunityLogic === "OR" } as const;
}

function singleSelectionOptions(item: IndexedEntry, selection: ReturnType<typeof singleKitSelection>, matches: boolean) {
  const options: KitFacetOption[] = [];
  const { facet, value, or } = selection;
  // Only the selected OR facet can contribute from a nonmatching kit.
  if (!matches) {
    if (or) for (const name of item[facet]) options.push([facet, name]);
    return options;
  }

  // All choices on the selected facet remain valid. Restrict the opposite facet,
  // forms and directions to matching applications. Protections are independent.
  const sources = facet === "abilities" ? item.kit.abilities.filter(a => a.name === value)
    : facet === "categories" ? item.kit.abilities.filter(a => a.categories.includes(value))
    : item.kit.abilities;
  // Iterate the original sets to preserve option order even for repeated sources.
  const abilities = facet === "categories" ? new Set(sources.map(a => a.name)) : null;
  const categories = facet === "abilities" ? new Set(sources.flatMap(a => a.categories)) : null;
  for (const name of item.abilities) if (!abilities || abilities.has(name)) options.push(["abilities", name]);
  for (const name of item.categories) if (!categories || categories.has(name)) options.push(["categories", name]);
  for (const name of item.immunities) options.push(["immunities", name]);
  for (const form of EFFECT_FORMS) {
    if (sources.some(a => a.metadata.effectForm === form)) options.push(["forms", form]);
  }
  for (const direction of EFFECT_DIRECTIONS) {
    if (sources.some(a => a.metadata.effectDirection === direction)) options.push(["directions", direction]);
  }
  return options;
}

function matchingKitOptions(item: IndexedEntry, filters: RosterKitFilters) {
  const options: KitFacetOption[] = [];
  for (const [facet, logic] of [
    ["abilities", filters.abilityLogic ?? "AND"],
    ["categories", filters.categoryLogic ?? "OR"],
    ["immunities", filters.immunityLogic ?? "AND"],
  ] as const) {
    for (const candidate of item[facet]) {
      const selected = logic === "AND" ? [...new Set([...filters[facet], candidate])] : [candidate];
      if (matchesPreparedRosterKitFilters(item.kit, { ...filters, [facet]: selected })) options.push([facet, candidate]);
    }
  }
  for (const form of EFFECT_FORMS) {
    if (matchesPreparedRosterKitFilters(item.kit, { ...filters, effectForms: [form] })) options.push(["forms", form]);
  }
  for (const direction of EFFECT_DIRECTIONS) {
    if (matchesPreparedRosterKitFilters(item.kit, { ...filters, effectDirections: [direction] })) options.push(["directions", direction]);
  }
  return options;
}

/** Counts are per matching roster entry, just like the results (not per source application).
 * OR facets ignore their own selections; AND facets retain them and test each extra choice.
 * Every other facet, search term and source qualifier remains active.
 */
export function filterRosterWithFacets<T extends FilterableRosterEntry>(index: RosterFilterIndex<T>, filters: RosterFiltersState) {
  const counts: RosterFacetCounts = {
    stars: Object.create(null), ranks: Object.create(null), ascension: Object.create(null), classes: Object.create(null),
    tags: Object.create(null), abilities: Object.create(null), categories: Object.create(null), immunities: Object.create(null),
    forms: Object.create(null), directions: Object.create(null),
  };
  const add = (facet: keyof RosterFacetCounts, value: string | number) => {
    const target = counts[facet] as Record<string, number>;
    target[value] = (target[value] ?? 0) + 1;
  };
  const search = filters.search.toLowerCase();
  const entries: T[] = [];
  // With no kit constraints the index already contains every eligible option
  // for this rarity. Avoid re-testing the full kit once per individual effect.
  const unqualified = !filters.effectForms?.length && !filters.effectDirections?.length
    && filters.includeResistances !== false && filters.minResistancePotency == null;
  const selections = filters.abilities.length + filters.categories.length + filters.immunities.length;
  const allEffects = unqualified && selections === 0;
  const singleSelection = unqualified && selections === 1 ? singleKitSelection(filters) : null;

  // Prepared kits already account for rarity. Only kit decisions are shared
  // across owners, and only for this set of filters.
  const kitMatches = new Map<PreparedRosterKit, boolean>();
  const kitOptions = new Map<PreparedRosterKit, KitFacetOption[]>();
  function matchesKit(item: IndexedEntry) {
    // The indexed sets already reflect this rarity, including projected resistances.
    if (singleSelection) return item[singleSelection.facet].has(singleSelection.value);
    const { kit } = item;
    const cached = kitMatches.get(kit);
    if (cached !== undefined) return cached;
    const match = matchesPreparedRosterKitFilters(kit, filters);
    kitMatches.set(kit, match);
    return match;
  }

  for (const item of index.base(filters.stars, filters.showUnowned)) {
    const basic = matchesBasic(item, filters, search);
    const tags = matchesTags(item, filters);
    const kit = allEffects || matchesKit(item);
    if (basic && tags && kit) {
      entries.push(item.entry.isUnowned && filters.stars.length
        ? { ...item.entry, id: `${item.entry.id}-${filters.stars.join("-")}` }
        : item.entry);
    }

    if (tags && kit) {
      if (matchesBasic(item, filters, search, "classes")) add("classes", item.entry.champion.class);
      if (!(item.entry.isUnowned && item.entry.champion.isPlayable === false) && matchesBasic(item, filters, search, "ranks")) {
        for (const rank of [1, 2, 3, 4, 5, 6]) if (item.entry.isUnowned || item.entry.rank === rank) add("ranks", rank);
      }
      if (!(item.entry.isUnowned && item.entry.champion.isPlayable === false) && matchesBasic(item, filters, search, "ascension")) add("ascension", getRosterAscensionLevel(item.entry));
    }
    if (!basic) continue;
    if (kit && (filters.tagLogic === "OR" || tags)) for (const tag of item.tags) add("tags", tag);
    if (!tags) continue;

    if (allEffects) {
      for (const facet of ["abilities", "categories", "immunities"] as const) {
        for (const value of item[facet]) add(facet, value);
      }
      for (const form of EFFECT_FORMS) {
        if (item.kit.abilities.some(a => a.metadata.effectForm === form)) add("forms", form);
      }
      for (const direction of EFFECT_DIRECTIONS) {
        if (item.kit.abilities.some(a => a.metadata.effectDirection === direction)) add("directions", direction);
      }
      continue;
    }

    // Even nonmatching kits can contribute OR alternatives.
    let options = kitOptions.get(item.kit);
    if (!options) {
      options = singleSelection ? singleSelectionOptions(item, singleSelection, kit) : matchingKitOptions(item, filters);
      kitOptions.set(item.kit, options);
    }
    for (const [facet, value] of options) add(facet, value);
  }

  // Changing rarity also changes which missing owned rarities produce an unowned card.
  for (const rarity of ROSTER_ADD_STARS) {
    const candidate = { ...filters, stars: [rarity] };
    for (const item of index.base([rarity], filters.showUnowned)) {
      if (matchesBasic(item, candidate, search) && matchesTags(item, candidate)
        && (allEffects || matchesKit(item))) add("stars", rarity);
    }
  }
  return { entries, counts };
}
