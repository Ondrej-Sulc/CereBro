import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { QuestMap, QuestSummary } from "@cerebro/core/domain/game-quests";
import { projectQuestSource } from "./graph";
import { resolveRoute, RouteError, selectRouteTarget } from "./route";
import type { PlanSource, RouteChoices, RouteOptions } from "./route-types";

function fixture(directory: string, id: string) {
  function read(file: string) {
    return JSON.parse(readFileSync(new URL(`../../../../src/data/game-quests/${file}.json`, import.meta.url), "utf8"));
  }
  const map: QuestMap = read(`${directory}/${id}`);
  const summary: QuestSummary = [...read("catalog"), ...read("progressed-catalog")].find(q => q.id === id);
  return projectQuestSource({ ...summary, mapSourceHash: map.sourceHash }, map);
}

const necropolis = fixture("progressed-maps", "me_necropolis_quest");
const illustrated = { "27,26": "26,27", "24,29": "24,30", "24,23": "23,23" };
const index = (name: string) => necropolis.encounters.find(e => e.name === name)!.id;
const plan = (options?: RouteOptions) => resolveRoute(necropolis, options);
const byName = (name: string, options: RouteOptions = {}) =>
  selectRouteTarget(necropolis, options, { encounterId: index(name) });

describe("Necropolis planning in the Explorer graph", () => {
  it("recreates the owner's six sections from placements, independent of source indices", () => {
    const route = plan({ choices: illustrated, strict: true });
    expect(route.pathIndex).toBe(2);
    expect(route.encounters).toHaveLength(15);
    expect(route.encounters[0]).toMatchObject({ gameId: "ex_titania", kind: "fight" });
    expect(route.encounters[7].gameId).toBe("ex_silversurfer");
    expect(route.encounters.at(-1)?.name).toBe("NAMELESS GRANDMASTER");
    expect(route.sections.map(section => section.kind === "shared" ?
      [section.label, section.encounters.length] :
      [section.options.find(branch => branch.selected)?.label, section.options.map(o => o.encounters.length)]))
      .toEqual([["Left", [0, 0]], ["Path 1", [3, 3, 3]], ["Shared 1", 4], ["Path 3", [3, 3, 3]], ["Shared 2", 4], ["Boss", 1]]);
    expect(plan({ pathIndex: 0 }).encounters[0].name).toBe("EX. RED GOBLIN");
    expect(plan({ pathIndex: 2 }).choices).toEqual(illustrated);
  });

  it("offers every combination, round-trips the seven examples and eleven additional walks", () => {
    const walks = new Set<string>(), recorded = new Set<number>();
    for (const [side, first, second] of [["26,27", "24,29", "24,23"], ["28,27", "30,29", "30,23"]]) {
      for (const a of necropolis.nodes[first].next) {
        for (const b of necropolis.nodes[second].next) {
          const choices = { "27,26": side, [first]: a, [second]: b };
          const result = plan({ choices, strict: true });
          expect(result.choices).toEqual(choices);
          expect(result.encounters).toHaveLength(15);
          expect(new Set(result.nodes).size).toEqual(result.nodes.length);
          if (result.pathIndex !== null) recorded.add(result.pathIndex);
          walks.add(result.nodes.join(">"));
        }
      }
    }
    expect(walks.size).toBe(18);
    expect(recorded.size).toBe(7);
  });

  it("tapping a different fork, fight or portal retains compatible choices after merges", () => {
    const early = byName("EX. SAURON", { choices: illustrated });
    expect(early.choices["24,23"]).toBe(illustrated["24,23"]);
    expect(early.encounters[7].name).toBe("EX. SILVER SURFER");
    const later = byName("EX. APOCALYPSE", { choices: early.choices });
    expect(later.encounters[0].name).toBe("EX. SAURON");
    expect(later.encounters[7].name).toBe("EX. APOCALYPSE");
    const viaPortal = selectRouteTarget(necropolis, { choices: illustrated }, { from: "29,42", to: "30,23" });
    expect(viaPortal.choices["27,26"]).toBe("28,27");
    const back = selectRouteTarget(necropolis, { choices: { ...illustrated, ...viaPortal.choices } }, { node: "24,33" });
    expect(back.choices).toEqual(illustrated);
    expect(back.focusEncounterId).toBe(index("EX. TITANIA"));
    expect(byName("NAMELESS GRANDMASTER", { choices: illustrated }).choices).toEqual(illustrated);
    expect(() => selectRouteTarget(necropolis, {}, { from: "27,26", to: "27,30" })).toThrow(RouteError);
  });

  it("can open a bookmarked off-route node but rejects a new unavailable target", () => {
    const opened = plan({ pathIndex: 0, node: "24,33" });
    expect(opened.encounters[0].name).toBe("EX. TITANIA");
    expect(opened.focusEncounterId).toBe(index("EX. TITANIA"));
    expect(plan({ pathIndex: 0, node: "missing" }).pathIndex).toBe(0);
    expect(() => selectRouteTarget(necropolis, { choices: illustrated }, { node: "missing" })).toThrow(RouteError);
  });

  it("distinguishes a recommendation from a required side, path and early endpoint", () => {
    const right = { "27,26": "28,27", "30,29": "30,30" };
    const advisory = { recommended: right };
    expect(plan({ rules: advisory }).encounters[0].name).toBe("EX. JUBILEE");
    expect(byName("EX. TITANIA", { rules: advisory }).encounters[0].name).toBe("EX. TITANIA");
    const rules = { required: right, recommended: right, endEncounterId: index("EX. SUNSPOT") };
    const route = plan({ rules, choices: illustrated });
    expect(route.encounters).toHaveLength(7);
    expect(route.choices).toEqual(right);
    expect(route.encounters.at(-1)?.name).toBe("EX. SUNSPOT");
    expect(route.availableNodes).not.toContain("27,30");
    expect(route.pathIndex).toBeNull();
    expect(route.sections.flatMap(s => s.kind === "choice" ? s.options.filter(o => !o.locked).map(o => o.label) : []))
      .toEqual(["Right", "Path 4"]);
    for (const forbidden of ["EX. TITANIA", "EX. ODIN", "EX. STRYFE", "NAMELESS GRANDMASTER"]) {
      expect(() => byName(forbidden, { rules })).toThrow(RouteError);
    }
    expect(plan({ rules, choices: right, strict: true }).encounters).toEqual(route.encounters);
  });

  it("prevents bypassing an interior required fork by taking the other side", () => {
    const rules = { required: { "24,29": "24,30" }, endEncounterId: index("EX. PSYCHO-MAN") };
    const route = plan({ rules, pathIndex: 0 });
    expect(route.choices).toEqual({ "27,26": "26,27", "24,29": "24,30" });
    expect(route.encounters).toHaveLength(7);
    expect(() => byName("EX. RED GOBLIN", { rules: { required: rules.required } })).toThrow(RouteError);
    expect(() => plan({ rules: { ...rules, endEncounterId: index("EX. SUNSPOT") } })).toThrow(RouteError);
    expect(() => plan({ rules: { endEncounterId: "not-an-encounter" } })).toThrow(RouteError);
    expect(() => plan({ rules: { required: { "wrong": "branch" } } })).toThrow(RouteError);
  });

  it("does not accept stale, inactive, omitted or newly blocked choices in a save", () => {
    const invalid: RouteChoices[] = [
      { "27,26": "26,27" }, { ...illustrated, "27,26": "27,30" },
      { ...illustrated, unknown: "swap" }, { ...illustrated, "30,29": "30,30" },
    ];
    for (const choices of invalid) expect(() => plan({ choices, strict: true })).toThrow(RouteError);
    expect(() => plan({ strict: true, choices: illustrated, rules: { required: { "27,26": "28,27" } } })).toThrow(RouteError);
    expect(() => plan({ strict: true, choices: illustrated, pathIndex: 0 })).toThrow(RouteError);
  });
});

describe("bounded route discovery", () => {
  it("keeps reachable exits when a cycle cut detaches a different loop", () => {
    const edges = [[1, 7], [2, 6], [3, 7], [4, 2], [5, 6], [6], [7], [8, 1], []];
    const nodes = Object.fromEntries(edges.map((out, i) => [
      String(i), { id: String(i), next: out.map(String), encounterIds: [] },
    ]));
    const source = { ...necropolis, nodes, start: "0", end: "8", encounters: [], examples: [] };
    const direct = selectRouteTarget(source, {}, { from: "0", to: "7" });
    expect(direct.nodes).toEqual(["0", "7", "8"]);
    expect(direct.availableEdges).not.toContainEqual({ from: "7", to: "1" });
    expect(direct.availableEdges).not.toContainEqual({ from: "3", to: "2" });
    expect(selectRouteTarget(source, { choices: direct.choices }, { node: "5" }).nodes)
      .toEqual(["0", "1", "2", "3", "4", "5", "6", "7", "8"]);
  });

  it("preserves all 26 simple walks through the one looping map without offering a return to a visited tile", () => {
    const source = fixture("progressed-maps", "a06_ch01_q03");
    const pending = [[source.start]];
    const paths: string[][] = [];
    while (pending.length) {
      const current = pending.pop()!, id = current.at(-1)!;
      if (id === source.end) paths.push(current);
      else for (const next of source.nodes[id].next) {
        if (!current.includes(next)) pending.push([...current, next]);
      }
    }
    expect(paths).toHaveLength(26);
    for (const walk of paths) {
      const choices = Object.fromEntries(walk.flatMap((id, i) => source.nodes[id].next.length > 1 ? [[id, walk[i + 1]]] : []));
      const result = resolveRoute(source, { choices, strict: true });
      expect(result.nodes).toEqual(walk);
      expect(result.sections.every(s => s.kind !== "choice" || s.options.some(o => o.selected && !o.locked))).toBe(true);
    }
  });

  it("resolves 80 independent forks without generating the 2^80 full walks", () => {
    const nodes: PlanSource["nodes"] = {};
    for (let i = 0; i < 80; i++) {
      const id = String(i);
      nodes[id] = { id, next: [`a${i}`, `b${i}`], encounterIds: [] };
      for (const branch of nodes[id].next) nodes[branch] = { id: branch, next: [String(i + 1)], encounterIds: [] };
    }
    nodes["80"] = { id: "80", next: [], encounterIds: [] };
    nodes["0"].portals = ["b0"];
    const source = { ...necropolis, nodes, start: "0", end: "80", examples: [], encounters: [] };
    const route = selectRouteTarget(source, { choices: { "1": "b1", "79": "b79" } }, { node: "b44" });
    expect(route.choices).toMatchObject({ "1": "b1", "44": "b44", "79": "b79" });
    expect(route.nodes).toHaveLength(161);
    expect(route.sections[0]).toMatchObject({ kind: "choice", options: [{ label: "Path 1" }, { label: "Portal 2" }] });
    expect(route.availableEdges).toHaveLength(320);
    expect(route.encounters).toEqual([]);
  });
});
