import type { PlanSource, RouteAlternative, RouteEncounter, RouteRules, RouteSection } from "./route-types";
import type { RouteView } from "./route-graph";

/** Include regions once, at the first possible position the walk crosses. */
export function orderedEncounters(source: PlanSource, walk: string[], byId: Map<string, RouteEncounter>) {
  const ids = new Set(walk.flatMap(node => source.nodes[node].encounterIds));
  return [...ids].map(id => byId.get(id)!);
}

function preview(source: PlanSource, id: string, incoming: Map<string, string[]>, end: string) {
  const nodes: string[] = [];
  const seen = new Set<string>();
  let cursor = id;
  while (!seen.has(cursor) && incoming.get(cursor)!.length === 1) {
    nodes.push(cursor);
    seen.add(cursor);
    const next = source.nodes[cursor].next;
    if (cursor === end || next.length !== 1) break;
    cursor = next[0];
  }
  return nodes;
}

export function routeSections(
  source: PlanSource, walk: string[], rules: RouteRules, views: RouteView[],
  incoming: Map<string, string[]>, byId: Map<string, RouteEncounter>,
): RouteSection[] {
  const sections: RouteSection[] = [];
  const shown = new Set<string>();
  let shared: RouteEncounter[] = [], active = views, junction = 0, group = 0;
  function flush() {
    if (!shared.length) return;
    let label = "Fights";
    if (source.ref.kind === "tower") label = "Floors";
    else if (shared.length === 1 && shared[0].boss) label = "Boss";
    else if (junction > 0) label = `Shared ${++group}`;
    sections.push({ kind: "shared", id: `shared:${shared[0].id}`, label, encounters: shared });
    shared = [];
  }
  for (let i = 0; i < walk.length; i++) {
    const id = walk[i], next = walk[i + 1], node = source.nodes[id];
    for (const encounter of node.encounterIds) {
      if (shown.has(encounter)) continue;
      const fight = byId.get(encounter)!;
      if (fight.boss) flush();
      shared.push(fight);
      shown.add(encounter);
      if (fight.boss) flush();
    }
    if (!next) break;
    if (node.next.length > 1) {
      flush();
      junction++;
      const options = node.next.map((to, position): RouteAlternative => {
        const nodes = preview(source, to, incoming, walk[walk.length - 1]);
        const encounters = orderedEncounters(source, nodes, byId).filter(fight => !shown.has(fight.id));
        const locked = !active.some(view => view.get(id)?.includes(to));
        const lockedReason = rules.required?.[id] ? "This objective requires a different branch." :
          rules.endEncounterId ? "This branch cannot reach the required finish." :
          rules.required ? "This branch skips a required section." : "This branch would revisit a location.";
        const destination = source.nodes[to];
        const label = node.labels?.[to] ?? encounters[0]?.name ?? destination.gates?.[0]
          ?? (node.portals?.includes(to) ? `Portal ${position + 1}` : `Path ${position + 1}`);
        return {
          id: to, label, selected: next === to, locked, ...(locked && { lockedReason }),
          recommended: !locked && rules.recommended?.[id] === to, nodes, encounters,
        };
      });
      const labels = options.map(option => option.label);
      options.forEach((option, position) => {
        if (labels.indexOf(option.label) !== labels.lastIndexOf(option.label)) {
          option.label = `Path ${position + 1} · ${option.label}`;
        }
      });
      const selected = options.find(option => option.selected)!;
      selected.encounters.forEach(fight => shown.add(fight.id));
      sections.push({ kind: "choice", id, label: node.labels && id === source.start ? "Side" : `Junction ${junction}`, options });
    }
    // A loop may present an option that is legal from a different entry only.
    if (views.length > 1) active = active.filter(view => view.get(id)?.includes(next));
  }
  flush();
  return sections;
}
