import { createHash } from "node:crypto";
import { verifyLegacyOrder, type LegacyOrder } from "./legacy-order";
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
  encounters: { id: string; sequence: number; routePathId: string | null; defenderId: number | null }[];
  routeSections: { id: string; order: number; parentPathId: string | null; paths: { id: string; order: number }[] }[];
};

type LegacyChoice = { questRouteSectionId: string; questRoutePathId: string };
type LegacyAncestry = Map<string | null, LegacyChoice[]>;
type AliasGroups = Map<string, { section: string; copies: Map<string, LegacyChoice[]> }>;
type VerifiedBinding = { groups: AliasGroups; order: LegacyOrder; source?: PlanSource };

// Install only audited, completed entries here. Never read a player export or env-supplied manifest.
export const reviewedLegacyBindings: readonly LegacyBindingEntry[] = [];

function byId(a: { id: string }, b: { id: string }) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Pin authored sequence and path defaults independently of database result order. */
export function legacyDefinitionDigest(quest: LegacyDefinition): string {
  return createHash("sha256").update(JSON.stringify([
    quest.id,
    [...quest.encounters].sort(byId).map(e => [e.id, e.routePathId, e.defenderId, e.sequence]),
    [...quest.routeSections].sort(byId).map(s => [
      s.id, s.parentPathId, s.order, [...s.paths].sort(byId).map(p => [p.id, p.order]),
    ]),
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

/** A null result blocks both authoring and progress. */
export function verifyLegacyBinding(binding: LegacyBinding, quest: LegacyDefinition, source?: PlanSource): VerifiedBinding | null {
  if (source ? !matchesSource(source, binding) : !validAliases(binding) || !dictionary(binding.paths)) return null;
  if (binding.schemaVersion !== 1 || binding.questPlanId !== quest.id ||
      (binding.definitionDigest !== undefined && binding.definitionDigest !== legacyDefinitionDigest(quest)) ||
      !sameIds(Object.keys(binding.encounters), quest.encounters.map(e => e.id)) ||
      !sameIds(Object.keys(binding.paths), quest.routeSections.map(s => s.id))) return null;

  const owners = new Map<string, string>();
  for (const section of quest.routeSections) {
    if (!section.paths.length || !dictionary(binding.paths[section.id]) ||
        !sameIds(Object.keys(binding.paths[section.id]), section.paths.map(path => path.id))) return null;
    for (const path of section.paths) {
      if (owners.has(path.id) || !dictionary(binding.paths[section.id][path.id])) return null;
      owners.set(path.id, section.id);
    }
  }
  const sections = new Map(quest.routeSections.map(s => [s.id, s]));
  const ancestry: LegacyAncestry = new Map([[null, []]]);
  for (const path of owners.keys()) {
    const seen = new Set<string>();
    const choices: LegacyChoice[] = [];
    for (let cursor: string | null = path; cursor !== null;) {
      const owner = owners.get(cursor);
      if (!owner || seen.has(owner)) return null;
      seen.add(owner);
      choices.push({ questRouteSectionId: owner, questRoutePathId: cursor });
      cursor = sections.get(owner)!.parentPathId;
    }
    ancestry.set(path, choices);
  }
  if (quest.encounters.some(e => !ancestry.has(e.routePathId))) return null;

  const encounters = new Map(quest.encounters.map(e => [e.id, e]));
  const groups: AliasGroups = new Map();
  for (const [placement, ids] of Object.entries(binding.aliases ?? {})) {
    const defender = encounters.get(ids[0])!.defenderId;
    if (defender === null || !Number.isSafeInteger(defender)) return null;
    const copies = new Map<string, LegacyChoice[]>();
    for (const id of ids) {
      const row = encounters.get(id)!;
      if (row.defenderId !== defender) return null;
      // Only a forced corridor explicitly reviewed as {} is transparent.
      // Any decision at or above the shared fork must be proven by hard locks.
      const context = ancestry.get(row.routePathId)!.filter(({ questRouteSectionId: section, questRoutePathId: path }) =>
        sections.get(section)!.paths.length > 1 || Object.keys(binding.paths[section][path]).length > 0);
      if (!context.length) return null;
      copies.set(id, context);
    }
    const branches = [...copies.values()].map(context => context[0]);
    const section = sections.get(branches[0].questRouteSectionId)!;
    if (!sameIds(branches.map(c => c.questRoutePathId), section.paths.map(p => p.id))) return null;
    groups.set(placement, { section: section.id, copies });
  }
  const order: LegacyOrder = new Map();
  for (const { id, sequence, routePathId } of quest.encounters) {
    const placement = binding.encounters[id];
    const rows = order.get(placement) ?? [];
    const paths = new Map(ancestry.get(routePathId)!.map(c => [c.questRouteSectionId, c.questRoutePathId]));
    rows.push({ id, sequence, paths });
    order.set(placement, rows);
  }
  if (source && (!verifyBranches(source, binding, quest, ancestry, groups) || !verifyLegacyOrder(source, order))) return null;
  return { groups, order, source };
}

export function isLegacyBindingCurrent(binding: LegacyBinding, quest: LegacyDefinition, source?: PlanSource): boolean {
  return verifyLegacyBinding(binding, quest, source) !== null;
}

/** Unlocked alternatives must still agree. Recommendations, defaults and fixed import edges are never locks. */
export function lockedLegacyCopies(
  binding: LegacyBinding, { groups, order, source }: VerifiedBinding,
  objective: { routeChoices: (LegacyChoice & { isLocked: boolean })[]; endpointEncounterId: string | null } | null,
) {
  const locks = new Map(objective?.routeChoices.filter(c => c.isLocked).map(c => [c.questRouteSectionId, c.questRoutePathId]));
  const selected = new Map<string, string>();
  for (const [placement, { copies }] of groups) {
    for (const [id, context] of copies) {
      if (context.every(c => locks.get(c.questRouteSectionId) === c.questRoutePathId)) selected.set(placement, id);
    }
  }
  const endpoint = objective?.endpointEncounterId;
  if (endpoint !== undefined && endpoint !== null) {
    const id = binding.encounters[endpoint];
    const target = order.get(id)?.find(row => row.id === endpoint);
    if (!source || !target || (groups.has(id) && selected.get(id) !== endpoint)) return null;
    const required = resolveLegacyChoices(binding, objective!.routeChoices.filter(c => c.isLocked));
    if (!required || !verifyLegacyOrder(source, order, { id, sequence: target.sequence, required, locked: selected })) return null;
  }
  return selected;
}

/** Prove placements on the real graph, even on branches this player never took.
 * A single-path section may be a shared corridor with no corresponding fork.
 * Its placements must still occur on every walk through the parent context. */
function verifyBranches(
  source: PlanSource, binding: LegacyBinding, quest: LegacyDefinition, ancestry: LegacyAncestry, groups: AliasGroups,
) {
  const sections = new Map(quest.routeSections.map(s => [s.id, s]));
  const contexts = new Map([...ancestry.keys()].map(path => [
    path, { present: new Set<string>(), absent: new Set<string>() },
  ]));
  // The actual placement must be unavoidable under the common parent, even
  // on a walk not listed as a classic path. It must not leak to the opposite side.
  for (const [id, group] of groups) contexts.get(sections.get(group.section)!.parentPathId)!.present.add(id);
  for (const encounter of quest.encounters) {
    const id = binding.encounters[encounter.id];
    contexts.get(encounter.routePathId)!.present.add(id);
    for (const { questRouteSectionId: section, questRoutePathId: path } of ancestry.get(encounter.routePathId)!) {
      if (groups.get(id)?.section === section) continue;
      for (const sibling of sections.get(section)!.paths) {
        if (sibling.id !== path) contexts.get(sibling.id)!.absent.add(id);
      }
    }
  }
  for (const [path, { present, absent }] of contexts) {
    const edges = resolveLegacyChoices(binding, ancestry.get(path)!);
    if (!edges) return false;
    try {
      if (!verifyPlacementContext(source, { ...binding.fixedChoices, ...edges }, present, absent)) return false;
      if (groups.size && binding.fixedChoices) {
        const shared = [...present].filter(id => groups.has(id));
        const excluded = [...absent].filter(id => groups.has(id));
        if ((shared.length || excluded.length) && !verifyPlacementContext(source, edges, shared, new Set(excluded))) return false;
      }
    } catch (error) {
      if (error instanceof RouteError) return false;
      throw error;
    }
  }
  return true;
}

function verifyPlacementContext(source: PlanSource, required: RouteChoices, present: Iterable<string>, absent: Set<string>) {
  const { views } = legalViews(source, { required });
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
