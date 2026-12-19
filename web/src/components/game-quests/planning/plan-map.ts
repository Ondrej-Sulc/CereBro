import { coordinateKey, type Coordinate, type QuestMap } from "@cerebro/core/domain/game-quests";
import type { ResolvedRoute, RouteRules } from "@/lib/explorer-planning/route-types";

export type BranchState = "open" | "recommended" | "required" | "locked";
type Branch = {
  from: string;
  to: string;
  state: BranchState;
  description: string;
  selected: boolean;
};

export type PlanMap = {
  coordinates: Coordinate[];
  availableEdges: Set<string>;
  recommendedEdges: Set<string>;
  requiredEdges: Set<string>;
  encounters: Set<string>;
  assigned: Set<string>;
  finish: string | null;
  finishNode: string | null;
  branches: Branch[];
  routeDescription: string | null;
  onAmbiguous: () => void;
  readOnly: boolean;
  onEdge: (from: string, to: string) => void;
};

export function describePlanMap(
  map: QuestMap, route: ResolvedRoute, rules: RouteRules, assigned: Set<string>, onEdge: PlanMap["onEdge"], readOnly = false,
  explainLocked?: (reason:string) => void,
): PlanMap {
  const tiles = new Map(map.tiles.map(t => [coordinateKey(t.coordinate), t.coordinate]));
  const coordinates = route.nodes.flatMap(node => {
    const coordinate = tiles.get(node);
    return coordinate ? [coordinate] : [];
  });
  const availableEdges = new Set(route.availableEdges.map(({ from, to }) => `${from}>${to}`));
  const lockedReasons = new Map<string,string>();
  const recommendedEdges = new Set<string>();
  const requiredEdges = new Set<string>();
  const branches: Branch[] = [];
  const selectedBranches: string[] = [];
  for (const section of route.sections) {
    if (section.kind !== "choice") continue;
    for (const option of section.options) {
      if (option.selected) selectedBranches.push(`${section.label}, ${option.label}`);
      // On looped maps a branch may be reachable only from another entry.
      // Its direct connector must respect this walk's disabled state.
      if (option.locked) {
        const key = `${section.id}>${option.id}`;
        availableEdges.delete(key);
        lockedReasons.set(key,option.lockedReason || "This branch is unavailable for the current route.");
      }
      const required = rules.required?.[section.id] === option.id;
      const state = option.locked ? "locked" : required ? "required" : option.recommended ? "recommended" : "open";
      branches.push({
        from: section.id, to: option.id, selected: option.selected, state,
        description: [section.label, option.label, state !== "open" && state, option.lockedReason,
          option.encounters.slice(0, 3).map(e => e.name).join(", ")].filter(Boolean).join(" · "),
      });
      const steps = [section.id, ...(option.nodes.length ? option.nodes : [option.id])];
      for (let i = 1; i < steps.length; i++) {
        const key = `${steps[i - 1]}>${steps[i]}`;
        if (option.recommended) recommendedEdges.add(key);
        if (required) requiredEdges.add(key);
      }
    }
  }
  return {
    coordinates, availableEdges, requiredEdges, recommendedEdges, branches,
    routeDescription: selectedBranches.length ? `Selected route. ${selectedBranches.join(". ")}.` : null,
    encounters: new Set(route.encounters.map(e => e.id)), assigned,
    finish: rules.endEncounterId ?? null, finishNode: rules.endEncounterId ? route.nodes.at(-1) ?? null : null, readOnly,
    onAmbiguous: () => explainLocked?.("Two paths meet here. Zoom in or tap farther along the path."),
    onEdge:(from,to) => {
      if (readOnly) return;
      const key = `${from}>${to}`;
      if (availableEdges.has(key)) onEdge(from,to);
      else explainLocked?.(lockedReasons.get(key) ?? "That path is outside the current objective.");
    },
  };
}
