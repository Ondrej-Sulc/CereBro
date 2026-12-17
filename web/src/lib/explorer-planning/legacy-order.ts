import { legalViews, RouteError, type RouteView } from "./route-graph";
import type { PlanSource, RouteChoices } from "./route-types";

type Occurrence = { id: string; sequence: number; paths: Map<string, string> };
export type LegacyOrder = Map<string, Occurrence[]>;

/** A shared placement can have different classic sequence numbers on each
 * sibling. Compare copies that can accompany one another, never the number
 * from the opposite fork. Without any such pair we require unambiguous order. */
function precedes(first: Occurrence[], second: Occurrence[]) {
  if (first.length === 1 && second.length === 1) return first[0].sequence < second[0].sequence;
  let ordered = true, compatible = false;
  for (const a of first) for (const b of second) {
    const reversed = a.sequence >= b.sequence;
    if (reversed) ordered = false;
    if ([...a.paths].some(([section, path]) => b.paths.has(section) && b.paths.get(section) !== path)) continue;
    if (reversed) return false;
    compatible = true;
  }
  return ordered || compatible;
}

/** A boolean per tile records whether *any* incoming path has already seen
 * a later classic fight. Stop at the first occurrence of the target, just as
 * the route resolver counts a region only once even if it spans many tiles. */
function orderedThrough(source: PlanSource, view: RouteView, order: LegacyOrder, target: string, rows: Occurrence[]) {
  const incoming = new Map([[source.start, false]]);
  for (const [node, next] of view) {
    let reversed = incoming.get(node);
    if (reversed === undefined) continue;
    let finished = false;
    for (const id of source.nodes[node].encounterIds) {
      if (id === target) {
        if (reversed) return false;
        finished = true;
        break;
      }
      const prior = order.get(id);
      if (!reversed && prior && !precedes(prior, rows)) reversed = true;
    }
    if (!finished) for (const to of next) {
      if (reversed || !incoming.has(to)) incoming.set(to, reversed);
    }
  }
  return true;
}

/** Check the mapped subsequence on every selectable walk, including routes
 * the current player did not choose. Unauthored native placements stay free.
 * The graph cost is one topological pass per mapped placement in each view,
 * independent of the number of routes through that graph. */
export function verifyLegacyOrder(
  source: PlanSource, order: LegacyOrder,
  endpoint?: { id: string; sequence: number; required: RouteChoices; locked: Map<string, string> },
) {
  if (!endpoint && order.size < 2) return true;
  const rules = endpoint && { required: endpoint.required, endEncounterId: endpoint.id };
  const scoped = endpoint ? new Map(order) : order;
  for (const [id, copy] of endpoint?.locked ?? []) {
    scoped.set(id, order.get(id)!.filter(row => row.id === copy));
  }
  try {
    const { views } = legalViews(source, rules);
    for (const view of views) {
      const present = new Set([...view.keys()].flatMap(node => source.nodes[node].encounterIds));
      for (const [id, rows] of scoped) {
        if (!present.has(id)) continue;
        // A post-cutoff selection must never become public on a different
        // branch, even on a tile that also contains the native finish.
        if (endpoint && rows.some(row => row.sequence > endpoint.sequence)) return false;
        if (!orderedThrough(source, view, scoped, id, rows)) return false;
      }
    }
  } catch (error) {
    if (error instanceof RouteError) return false;
    throw error;
  }
  return true;
}
