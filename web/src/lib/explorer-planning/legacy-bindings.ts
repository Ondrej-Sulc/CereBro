import { createHash } from "node:crypto";
import { legalViews, RouteError } from "./route-graph";
import type { PlanSource, PlanSourceRef, RouteChoices } from "./route-types";

/** Public guide definitions and stable layout IDs only. Never include player data. */
export type LegacyBinding = {
  schemaVersion: 1;
  questPlanId: string;
  sourceKey: string;
  sourceVersion: string;
  /** Mandatory on installed bindings. Detached projection fixtures can omit it. */
  definitionDigest?: string;
  encounters: Record<string, string>;
  /** Original section ID -> original path ID -> native junctions and outgoing destinations. */
  paths: Record<string, Record<string, RouteChoices>>;
  /** Native placement -> all mutually exclusive old copies of the same shared fight. */
  aliases?: Record<string, string[]>;
  /** Reviewed route decisions that have no corresponding old route section. */
  fixedChoices?: RouteChoices;
};

export type LegacyBindingEntry = { ref: PlanSourceRef; binding: LegacyBinding };

export type LegacyDefinition = {
  id: string;
  encounters: { id: string; routePathId: string | null; defenderId?: number | null }[];
  routeSections: { id: string; parentPathId?: string | null; paths: { id: string }[] }[];
};

type LegacyChoice = { questRouteSectionId: string; questRoutePathId: string };

// Install only audited, completed entries here. Never read a player export or env-supplied manifest.
export const reviewedLegacyBindings: readonly LegacyBindingEntry[] = [];

function byId(a: { id: string }, b: { id: string }) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Reordering query results is harmless. Moving an encounter, path or section is not. */
export function legacyDefinitionDigest(quest: LegacyDefinition): string {
  return createHash("sha256").update(JSON.stringify([
    quest.id,
    [...quest.encounters].sort(byId).map(e => [e.id, e.routePathId, e.defenderId]),
    [...quest.routeSections].sort(byId).map(s => [s.id, s.parentPathId, s.paths.map(p => p.id).sort()]),
  ])).digest("hex");
}

export function createLegacyBindingTemplate(source: PlanSource, quest: LegacyDefinition): LegacyBindingEntry {
  return {
    ref: source.ref,
    binding: {
      schemaVersion: 1,
      questPlanId: quest.id,
      sourceKey: source.key,
      sourceVersion: source.version,
      definitionDigest: legacyDefinitionDigest(quest),
      encounters: Object.fromEntries([...quest.encounters].sort(byId).map(e => [e.id, ""])),
      paths: Object.fromEntries([...quest.routeSections].sort(byId).map(section => [
        section.id, Object.fromEntries([...section.paths].sort(byId).map(path => [path.id, {}])),
      ])),
    },
  };
}

function validId(id: string) {
  return typeof id === "string" && !!id.trim() && id !== "prototype" && !(id in Object.prototype);
}

function dictionary(value: unknown) {
  return typeof value === "object" && value !== null &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function sameIds(a: string[], b: string[]) {
  const ids = new Set(a);
  return ids.size === a.length && ids.size === b.length && new Set(b).size === b.length &&
    b.every(id => validId(id) && ids.has(id));
}

function sameRef(a: PlanSourceRef, b: PlanSourceRef) {
  return a.kind === "quest"
    ? b.kind === "quest" && a.questId === b.questId
    : b.kind === "tower" && a.towerId === b.towerId && a.blockNumber === b.blockNumber;
}

function validAliases(binding: LegacyBinding) {
  if (!dictionary(binding.encounters) || (binding.aliases !== undefined && !dictionary(binding.aliases))) return false;
  const groups = new Map<string, string[]>();
  for (const [id, placement] of Object.entries(binding.encounters)) {
    if (!validId(id) || !validId(placement)) return false;
    const ids = groups.get(placement) ?? [];
    ids.push(id);
    groups.set(placement, ids);
  }
  const duplicates = [...groups].filter(([, ids]) => ids.length > 1);
  const aliases = binding.aliases ?? {};
  return sameIds(Object.keys(aliases), duplicates.map(([placement]) => placement)) &&
    duplicates.every(([placement, ids]) => Array.isArray(aliases[placement]) && sameIds(aliases[placement], ids));
}

function validEdges(source: PlanSource, choices: RouteChoices) {
  return dictionary(choices) && Object.entries(choices).every(([from, to]) => {
    const node = source.nodes[from];
    return validId(from) && validId(to) && node?.next.length > 1 &&
      node.next.includes(to) && Object.hasOwn(source.nodes, to);
  });
}

function validPaths(source: PlanSource, binding: LegacyBinding) {
  if (!dictionary(binding.paths) || (binding.fixedChoices !== undefined && !validEdges(source, binding.fixedChoices))) return false;
  return Object.entries(binding.paths).every(([section, paths]) => {
    if (!dictionary(paths)) return false;
    const alternatives = Object.entries(paths);
    return validId(section) && alternatives.length > 0 && alternatives.every(([path, choices], index) => {
      if (!validId(path) || !validEdges(source, choices)) return false;
      if (!Object.keys(choices).length && alternatives.length !== 1) return false;
      if (Object.keys(choices).some(key => Object.hasOwn(binding.fixedChoices ?? {}, key))) return false;
      // Every pair of alternatives must disagree at a junction. Extra edges alone
      // cannot distinguish two branches that would otherwise select the same route.
      return alternatives.slice(0, index).every(([, other]) =>
        Object.entries(choices).some(([from, to]) => Object.hasOwn(other, from) && other[from] !== to));
    });
  });
}

function matchesSource(source: PlanSource, binding: LegacyBinding) {
  if (binding.schemaVersion !== 1 || !validId(binding.questPlanId) ||
      binding.sourceKey !== source.key || binding.sourceVersion !== source.version ||
      !/^[a-f0-9]{64}$/.test(binding.definitionDigest ?? "") ||
      !validAliases(binding) || !validPaths(source, binding)) return false;
  const placements = new Map(source.encounters.map(e => [e.id, e.nodeId]));
  return placements.size === source.encounters.length && Object.values(binding.encounters).every(id => {
    const node = placements.get(id);
    return node && source.nodes[node]?.encounterIds.includes(id);
  });
}

/** Server-only, synchronous and DB-free. Ambiguous registrations disable both directions. */
export function getLegacyBinding(
  source: PlanSource,
  entries: readonly LegacyBindingEntry[] = reviewedLegacyBindings,
): LegacyBinding | null {
  const matches = entries.filter(entry => sameRef(entry.ref, source.ref) || entry.binding.sourceKey === source.key);
  if (matches.length !== 1) return null;
  const { ref, binding } = matches[0];
  if (!sameRef(ref, source.ref) || !matchesSource(source, binding) ||
      entries.filter(entry => entry.binding.questPlanId === binding.questPlanId).length !== 1) return null;
  return binding;
}

/** Check the public definition before projecting guides or importing any saved progress. */
export function isLegacyBindingCurrent(binding: LegacyBinding, quest: LegacyDefinition, source?: PlanSource): boolean {
  if (source ? !matchesSource(source, binding) : !validAliases(binding) || !dictionary(binding.paths)) return false;
  if (binding.schemaVersion !== 1 || binding.questPlanId !== quest.id ||
      (binding.definitionDigest !== undefined && binding.definitionDigest !== legacyDefinitionDigest(quest)) ||
      !sameIds(Object.keys(binding.encounters), quest.encounters.map(e => e.id)) ||
      !sameIds(Object.keys(binding.paths), quest.routeSections.map(s => s.id))) return false;

  const owners = new Map<string, string>();
  for (const section of quest.routeSections) {
    if (!dictionary(binding.paths[section.id]) ||
        !sameIds(Object.keys(binding.paths[section.id]), section.paths.map(path => path.id))) return false;
    for (const path of section.paths) {
      if (owners.has(path.id)) return false;
      owners.set(path.id, section.id);
    }
  }
  const sections = new Map(quest.routeSections.map(s => [s.id, s]));
  for (const section of quest.routeSections) {
    const seen = new Set([section.id]);
    let parent = section.parentPathId;
    while (parent != null) {
      const owner = owners.get(parent);
      if (!owner || seen.has(owner)) return false;
      seen.add(owner);
      parent = sections.get(owner)?.parentPathId;
    }
  }
  const paths = new Map(quest.encounters.map(e => [e.id, e.routePathId]));
  if (quest.encounters.some(e => e.routePathId !== null && !owners.has(e.routePathId))) return false;
  const aliasesMatch = Object.values(binding.aliases ?? {}).every(ids => {
    const siblings = ids.map(id => paths.get(id) ?? "");
    const section = sections.get(owners.get(siblings[0]) ?? "");
    const defenders = new Set(quest.encounters.filter(e => ids.includes(e.id)).map(e => e.defenderId));
    return !!section && defenders.size === 1 && sameIds(siblings, section.paths.map(p => p.id));
  });
  if (!aliasesMatch || !source) return aliasesMatch;
  return verifyBranches(source, binding, quest, owners);
}

/** Prove placements on the real graph, even on branches this player never took.
 * A single-path section may be a shared corridor with no corresponding fork.
 * Its placements must still occur on every walk through the parent context. */
function verifyBranches(
  source: PlanSource, binding: LegacyBinding, quest: LegacyDefinition, owners: Map<string, string>,
) {
  const sections = new Map(quest.routeSections.map(s => [s.id, s]));
  const contexts = new Map([null, ...owners.keys()].map(path => [
    path, { present: new Set<string>(), absent: new Set<string>() },
  ]));
  for (const encounter of quest.encounters) {
    const id = binding.encounters[encounter.id];
    let path = encounter.routePathId;
    contexts.get(path)!.present.add(id);
    // Copies of a shared fight must all be present, one on every sibling.
    while (path !== null) {
      const section = sections.get(owners.get(path)!)!;
      if (path !== encounter.routePathId || !binding.aliases?.[id]) {
        for (const sibling of section.paths) {
          if (sibling.id !== path) contexts.get(sibling.id)!.absent.add(id);
        }
      }
      path = section.parentPathId ?? null;
    }
  }
  for (const [path, { present, absent }] of contexts) {
    const choices: LegacyChoice[] = [];
    for (let cursor = path; cursor !== null;) {
      const section = sections.get(owners.get(cursor)!)!;
      choices.push({ questRouteSectionId: section.id, questRoutePathId: cursor });
      cursor = section.parentPathId ?? null;
    }
    const edges = resolveLegacyChoices(binding, choices);
    if (!edges) return false;
    try {
      const { views } = legalViews(source, { required: { ...binding.fixedChoices, ...edges } });
      for (const view of views) {
        if ([...view.keys()].some(node => source.nodes[node].encounterIds.some(id => absent.has(id)))) return false;
        // A topological pass finds any walk bypassing this placement, without enumerating paths.
        for (const id of present) {
          const reached = new Set([source.start]);
          for (const [node, next] of view) {
            if (!reached.has(node) || source.nodes[node].encounterIds.includes(id)) continue;
            if (node === source.end) return false;
            for (const to of next) reached.add(to);
          }
        }
      }
    } catch (error) {
      if (error instanceof RouteError) return false;
      throw error;
    }
  }
  return true;
}

/** Never silently overwrite conflicting edges or consume a path from another section. */
export function resolveLegacyChoices(binding: LegacyBinding, choices: LegacyChoice[]): RouteChoices | null {
  const sections = new Set<string>();
  const edges = new Map<string, string>();
  for (const { questRouteSectionId: section, questRoutePathId: path } of choices) {
    if (sections.has(section) || !Object.hasOwn(binding.paths, section) ||
        !Object.hasOwn(binding.paths[section], path)) return null;
    sections.add(section);
    for (const [from, to] of Object.entries(binding.paths[section][path])) {
      if (!validId(from) || !validId(to) || (edges.has(from) && edges.get(from) !== to)) return null;
      edges.set(from, to);
    }
  }
  return Object.fromEntries(edges);
}
