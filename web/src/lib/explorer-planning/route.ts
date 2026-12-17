import type { PlanSource, ResolvedRoute, RouteChoices, RouteOptions, RouteTarget } from "./route-types";
import { legalViews, RouteError, type RouteView } from "./route-graph";
import { orderedEncounters, routeSections } from "./route-sections";

export { RouteError } from "./route-graph";

type Candidate = {
  hit: boolean;
  matches: number;
  recommendations: number;
  next?: string;
};

function matchesTarget(source: PlanSource, target: RouteTarget | undefined, id: string, to?: string) {
  if (!target) return false;
  if ("node" in target) return id === target.node;
  if ("encounterId" in target) return source.nodes[id].encounterIds.includes(target.encounterId);
  return id === target.from && to === target.to;
}

/** One best continuation per node. A tapped edge/location wins, followed by
 * explicit player choices at this fork, retained later choices, then hints.
 * A recommendation never removes a reachable path. */
function chooseWalk(source: PlanSource, view: RouteView, preferred: RouteChoices, recommended: RouteChoices, target?: RouteTarget) {
  const best = new Map<string, Candidate>();
  for (const [id, next] of [...view].reverse()) {
    if (!next.length) {
      best.set(id, { hit: matchesTarget(source, target, id), matches: 0, recommendations: 0 });
      continue;
    }
    let top = -1;
    const base = view.size + 1;
    for (const to of next) {
      const suffix = best.get(to)!;
      const hit = suffix.hit || matchesTarget(source, target, id, to);
      const explicit = Number(preferred[id] === to);
      const matches = explicit + suffix.matches;
      const recommendations = Number(recommended[id] === to) + suffix.recommendations;
      const score = ((Number(hit) * 2 + explicit) * base + matches) * base + recommendations;
      if (score > top) {
        best.set(id, { hit, matches, recommendations, next: to });
        top = score;
      }
    }
  }
  const walk = [source.start];
  for (let step = best.get(source.start)!; step.next; step = best.get(step.next)!) walk.push(step.next);
  return { ...best.get(source.start)!, walk };
}

function sameChoices(a: RouteChoices, b: RouteChoices) {
  return Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(id => Object.hasOwn(b, id) && a[id] === b[id]);
}

function resolve(source: PlanSource, options: RouteOptions, target?: RouteTarget): ResolvedRoute {
  const { choices = {}, rules = {}, strict = false } = options;
  const { views, end, incoming } = legalViews(source, rules);
  const example = source.examples.find(path => path.index === options.pathIndex);
  const preferred = { ...example?.choices, ...choices };
  const walks = views.map(view => chooseWalk(source, view, preferred, rules.recommended ?? {}, target));
  const selected = walks.sort((a, b) => Number(b.hit) - Number(a.hit) ||
    b.matches - a.matches || b.recommendations - a.recommendations)[0];
  if (target && !selected.hit) {
    throw new RouteError(rules.endEncounterId ? "That location is outside this objective’s route." :
      Object.keys(rules.required ?? {}).length ? "This objective requires a different path." :
        "That location cannot be reached on a complete route.");
  }

  const nodes = selected.walk;
  const active: RouteChoices = {};
  const gates = new Set<string>(), swapNodes: string[] = [];
  nodes.forEach((id, i) => {
    const node = source.nodes[id];
    if (node.next.length > 1 && id !== end) active[id] = nodes[i + 1];
    if (node.swap) swapNodes.push(id);
    node.gates?.forEach(label => gates.add(label));
  });
  const pathIndex = end === source.end
    ? source.examples.find(path => sameChoices(path.choices, active))?.index ?? null
    : null;
  if (strict && (!sameChoices(choices, active) ||
    (options.pathIndex !== undefined && pathIndex !== options.pathIndex))) {
    throw new RouteError("The chosen branches do not match a complete route. Review the map and try again.");
  }

  const available = new Map<string, Set<string>>();
  for (const view of views) {
    for (const [from, next] of view) {
      const edges = available.get(from) ?? new Set<string>();
      for (const to of next) edges.add(to);
      available.set(from, edges);
    }
  }
  const byId = new Map(source.encounters.map(encounter => [encounter.id, encounter]));
  const encounters = orderedEncounters(source, nodes, byId);
  let focus: string | undefined;
  if (target && "encounterId" in target) focus = target.encounterId;
  else if (target && "node" in target) focus = source.nodes[target.node].encounterIds[0];
  else if (options.focusEncounterId && encounters.some(e => e.id === options.focusEncounterId)) focus = options.focusEncounterId;
  return {
    choices: active, nodes, encounters, gates: [...gates], swapNodes, pathIndex,
    availableNodes: [...available.keys()],
    availableEdges: [...available].flatMap(([from, next]) => [...next].map(to => ({ from, to }))),
    focusEncounterId: focus ?? null,
    sections: routeSections(source, nodes, rules, views, incoming, byId),
  };
}

/** Rebuild the complete walk from a small set of junction decisions. Inactive
 * branches may be kept by the UI. A strict write must submit the exact active set. */
export function resolveRoute(source: PlanSource, options: RouteOptions = {}): ResolvedRoute {
  // A stale bookmark must not make an otherwise valid map impossible to open.
  const target = options.focusEncounterId ? { encounterId: options.focusEncounterId }
    : options.node ? { node: options.node } : undefined;
  if (!target || options.strict) return resolve(source, options, target);
  try {
    return resolve(source, options, target);
  } catch (error) {
    if (!(error instanceof RouteError)) throw error;
    return resolve(source, options);
  }
}

/** A direct click is a request, unlike a bookmark. Reject incompatible targets
 * so the UI can leave the user's current selection intact and explain why. */
export function selectRouteTarget(source: PlanSource, options: RouteOptions, target: RouteTarget): ResolvedRoute {
  return resolve(source, { ...options, strict: false }, target);
}
