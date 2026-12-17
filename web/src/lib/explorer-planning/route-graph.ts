import type { PlanSource, RouteChoices, RouteRules } from "./route-types";

export class RouteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RouteError";
  }
}

/** Insertion order is topological. Edges all lead to a permitted finish. */
export type RouteView = Map<string, string[]>;

export function incomingEdges(source: PlanSource) {
  const incoming = new Map(Object.keys(source.nodes).map(id => [id, [] as string[]]));
  for (const { id, next } of Object.values(source.nodes)) {
    for (const to of next) {
      const row = incoming.get(to);
      if (!row) throw new RouteError("This map has an incomplete connection.");
      row.push(id);
    }
  }
  return incoming;
}

const edgeKey = (from: string, to: string) => `${from}>${to}`;

/** Remove a return edge at each possible first entry to a loop. A simple walk
 * cannot traverse that edge after entering the loop. Each resulting ordering
 * represents many routes. Never enumerate complete routes or unroll a loop.
 * The current catalog needs a single pass, except for one Act 6 map (two).
 * Reject unexpectedly complex future loops instead of guessing connectivity. */
function orderedViews(source: PlanSource, incoming: Map<string, string[]>) {
  const views: RouteView[] = [];
  const passes = [new Set<string>()];
  const seen = new Set<string>();
  const maxPasses = Math.min(256, Math.max(2, Math.floor(100_000 / Math.max(incoming.size, 1))));
  for (let pass = 0; pass < passes.length; pass++) {
    const cuts = passes[pass];
    const links = (id: string) => source.nodes[id].next.filter(to => !cuts.has(edgeKey(id, to)));
    // One cut can detach a different loop. It has no bearing on the walks
    // still reachable from the start in this ordering.
    const reachable = new Set([source.start]);
    for (const id of reachable) for (const to of links(id)) reachable.add(to);
    const remaining = new Map<string, number>();
    const queue: string[] = [];
    for (const id of reachable) {
      const n = incoming.get(id)!.filter(parent => reachable.has(parent) && !cuts.has(edgeKey(parent, id))).length;
      remaining.set(id, n);
      if (!n) queue.push(id);
    }
    const ordered: RouteView = new Map();
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i], next = links(id);
      ordered.set(id, next);
      for (const to of next) {
        const n = remaining.get(to)! - 1;
        remaining.set(to, n);
        if (!n) queue.push(to);
      }
    }
    if (ordered.size === reachable.size) {
      views.push(ordered);
      continue;
    }
    // Kahn's residual vertices all have a predecessor in the residual graph.
    // Following one predecessor until it repeats identifies an actual cycle.
    const predecessor = new Map<string, string>();
    let cursor = [...remaining].find(([, indegree]) => indegree > 0)![0];
    while (!predecessor.has(cursor)) {
      const prev = incoming.get(cursor)!.find(id => remaining.get(id)! > 0 && !cuts.has(edgeKey(id, cursor)))!;
      predecessor.set(cursor, prev);
      cursor = prev;
    }
    // Include all positions in this strongly connected component. If a
    // route enters it at X, no internal edge returning to X can be used.
    const forward = new Set([cursor]);
    for (const id of forward) for (const to of links(id)) forward.add(to);
    const cycle = new Set([cursor]);
    for (const id of cycle) {
      for (const prev of incoming.get(id)!) {
        if (forward.has(prev) && !cuts.has(edgeKey(prev, id))) cycle.add(prev);
      }
    }
    for (const id of cycle) {
      if (id !== source.start && !incoming.get(id)!.some(prev =>
        reachable.has(prev) && !cycle.has(prev) && !cuts.has(edgeKey(prev, id)))) continue;
      const next = new Set(cuts);
      for (const prev of incoming.get(id)!) if (cycle.has(prev)) next.add(edgeKey(prev, id));
      const key = [...next].sort().join("|");
      if (seen.has(key)) continue;
      if (passes.length >= maxPasses) throw new RouteError("This map has too many overlapping loops to plan safely.");
      passes.push(next);
      seen.add(key);
    }
  }
  return views;
}

/** An edge is available iff some complete start-to-end walk through it
 * includes every required transition. Filtering just the options *at* a
 * forced fork would let the player bypass that fork entirely. */
function restrictView(view: RouteView, start: string, end: string, required: RouteChoices) {
  const total = Object.keys(required).length;
  const before = new Map([[start, 0]]), after = new Map([[end, 0]]);
  const weight = (id: string, to: string) => Number(required[id] === to);
  for (const [id, next] of view) {
    if (id === end || !before.has(id)) continue;
    for (const to of next) before.set(to, Math.max(before.get(to) ?? -1, before.get(id)! + weight(id, to)));
  }
  if (before.get(end) !== total) return null;
  const result: RouteView = new Map();
  const ordered = [...view.keys()];
  for (let i = ordered.length - 1; i >= 0; i--) {
    const id = ordered[i];
    if (id === end) continue;
    for (const to of view.get(id)!) {
      if (after.has(to)) after.set(id, Math.max(after.get(id) ?? -1, weight(id, to) + after.get(to)!));
    }
  }
  for (const [id, next] of view) {
    if (!before.has(id) || !after.has(id) || before.get(id)! + after.get(id)! !== total) continue;
    result.set(id, id === end ? [] : next.filter(to =>
      after.has(to) && before.get(id)! + weight(id, to) + after.get(to)! === total));
  }
  return result;
}

export function legalViews(source: PlanSource, rules?: RouteRules) {
  const { required = {}, endEncounterId } = rules ?? {};
  const endpoint = endEncounterId === undefined ? undefined : source.encounters.find(e => e.id === endEncounterId);
  if (endEncounterId !== undefined && (!endpoint || endpoint.kind === "region")) {
    throw new RouteError("This objective needs a confirmed finish on the current map.");
  }
  const end = endpoint?.nodeId ?? source.end;
  const incoming = incomingEdges(source);
  if (!incoming.has(source.start) || !incoming.has(end)) {
    throw new RouteError("The start or finish is missing from this map.");
  }
  for (const [id, to] of Object.entries(required)) {
    if (!incoming.has(id) || source.nodes[id].next.length < 2 || !source.nodes[id].next.includes(to)) {
      throw new RouteError("A required branch no longer exists on this map.");
    }
  }
  const views = orderedViews(source, incoming)
    .map(v => restrictView(v, source.start, end, required))
    .filter((v): v is RouteView => !!v);
  if (!views.length) throw new RouteError("No complete route matches these requirements.");
  return { views, end, incoming };
}
