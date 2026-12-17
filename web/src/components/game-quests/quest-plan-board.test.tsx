// @vitest-environment jsdom
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type { Coordinate, QuestMap } from "@cerebro/core/domain/game-quests";
import type { ResolvedRoute } from "@/lib/explorer-planning/route-types";
import { QuestBoard } from "./quest-board";
import { describePlanMap, type PlanMap } from "./planning/plan-map";

const coordinates: Coordinate[] = [[0,0],[12,0],[0,12],[12,12]];
const map: QuestMap = {
  version: 1, questId: "branch", mapId: "branch", sourceHash: "a".repeat(64), sourceFile: "fixture.json",
  capturedAt: "2026-11-18T00:00:00Z", gridDimension: 13, adaptive: false, rewards: { fixedChampions: [], possibleCrystals: [] },
  tiles: coordinates.map((coordinate, index) => ({
    coordinate, nodeNumber: index, start: index === 0, final: index === 3, hidden: false,
    links: index === 0 ? [coordinates[1]] : index === 3 ? [] : [coordinates[3]], barrier: "", applications: [],
    randomPortal: false, portals: index ? [] : [{ target: coordinates[2], label: "Portal", tags: [], randomChance: 0 }],
  })),
  paths: [{ index: 0, coordinates: [coordinates[0], coordinates[1], coordinates[3]] }], encounters: [],
};

const route: ResolvedRoute = {
  choices: { "0,0":"0,12" }, nodes: ["0,0","0,12","12,12"], encounters: [], gates: [], swapNodes: [], pathIndex:null,
  focusEncounterId: null, availableNodes:["0,0","0,12","12,12"],
  availableEdges: [{ from: "0,0", to: "0,12" }, { from: "0,12", to: "12,12" }],
  sections: [{ kind:"choice", id: "0,0", label:"Fork", options: [
    { id:"12,0", label:"Right", selected:false, locked:true, recommended:false, nodes:["12,0"], encounters:[] },
    { id:"0,12", label:"Left", selected:true, locked:false, recommended:true, nodes:["0,12"], encounters:[] },
  ] }],
};
function board(plan: PlanMap) {
  return <QuestBoard map={map} portraits={{}} selected="0,0" pathIndex={0} plan={plan}
    onChoose={()=>{}} viewportRef={createRef<HTMLDivElement>()}/>;
}

let root: Root | undefined;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined; vi.unstubAllGlobals(); vi.restoreAllMocks();
});

it("expands the touched mobile fork without choosing, then acts on a deliberate second tap",async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  vi.stubGlobal("ResizeObserver",class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype,"clientWidth","get").mockReturnValue(364);
  vi.spyOn(HTMLElement.prototype,"clientHeight","get").mockReturnValue(414);
  const prior = HTMLElement.prototype.scrollTo;
  HTMLElement.prototype.scrollTo = vi.fn();
  const choose = vi.fn(), explain = vi.fn();
  const host = document.createElement("div");
  root = createRoot(host);
  try {
    await act(async () => root!.render(board(describePlanMap(map,route,{},new Set(),choose,false,explain))));
    const tap = async (selector:string) => act(async () => {
      host.querySelector(selector)!.dispatchEvent(new MouseEvent("click",{bubbles:true}));
    });
    const zoom = () => Number(host.querySelector("[data-zoom]")!.getAttribute("data-zoom"));
    const initial = zoom();
    await tap('[aria-label="Zoom in"]');
    expect(zoom()).toBeGreaterThan(initial);
    const viewport = host.querySelector<HTMLDivElement>('[aria-label="Scrollable quest map"]')!;
    viewport.setPointerCapture = vi.fn();
    const drag = (name:string,x:number) => {
      const event = new MouseEvent(name,{clientX:x,clientY:120,bubbles:true,button:0});
      Object.defineProperty(event,"pointerId",{value:1});
      viewport.dispatchEvent(event);
    };
    await act(async () => {drag("pointerdown",140);drag("pointermove",80);drag("pointerup",80);});
    expect(viewport.setPointerCapture).toHaveBeenCalledWith(1);
    await tap("[data-plan-expand]");
    expect(host.querySelector("[data-plan-options]")).toBeNull();
    await tap('[title="Show the whole map"]');
    expect(zoom()).toBeCloseTo(initial);
    await tap("[data-plan-expand]");
    expect(choose).not.toHaveBeenCalled();
    expect(host.querySelectorAll("[data-plan-options] [data-plan-branch]")).toHaveLength(2);
    await tap('[data-plan-branch="0,0>12,0"]');
    expect(choose).not.toHaveBeenCalled();
    expect(explain).toHaveBeenCalledOnce();
    expect(host.querySelector('[data-plan-options] [role="status"]')?.textContent).toContain("unavailable");
    await tap('[data-plan-branch="0,0>0,12"]');
    expect(choose).toHaveBeenCalledWith("0,0","0,12");
    expect(host.querySelector("[data-plan-options]")).toBeNull();
  } finally {HTMLElement.prototype.scrollTo = prior;}
});

it("highlights a non-example walk on the actual portal and marks locked alternatives", () => {
  const before = JSON.stringify(map);
  const plan = describePlanMap(map, route, { required: route.choices }, new Set(), vi.fn());
  const host = document.createElement("div");
  host.innerHTML = renderToString(board(plan));
  const edge = (to: string) => host.querySelector(`[data-route-edge][data-from='0,0'][data-to='${to}']`)!;
  expect(edge("0,12").getAttribute("data-route-selected")).toBe("true");
  expect(edge("0,12").hasAttribute("data-route-portal")).toBe(true);
  expect(edge("0,12").getAttribute("data-plan-state")).toBe("required");
  expect(edge("12,0").getAttribute("data-route-selected")).toBe("false");
  expect(edge("12,0").getAttribute("data-plan-state")).toBe("locked");
  expect(host.querySelector('[data-plan-branch][aria-disabled="true"]')?.textContent).toContain("Right");
  expect(host.querySelectorAll("[data-plan-edge]")).toHaveLength(4);
  expect(JSON.stringify(map)).toBe(before);
  host.innerHTML = renderToString(board({ ...plan, readOnly:true }));
  expect(host.querySelector("[data-plan-edge], [data-plan-branch][role=button]")).toBeNull();
});

it("routes clicks and keyboard activation through the exact directed branch", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const choose = vi.fn();
  const explain = vi.fn();
  const host = document.createElement("div");
  root = createRoot(host);
  await act(async () => root!.render(board(describePlanMap(map, route, {}, new Set(), choose,false,explain))));
  await act(async () => { host.querySelector('[data-plan-branch="0,0>12,0"]')!.dispatchEvent(new MouseEvent("click", {bubbles:true})); });
  expect(choose).not.toHaveBeenCalled();
  expect(explain).toHaveBeenCalledOnce();
  const branch = host.querySelector('[data-plan-branch="0,0>0,12"]')!;
  expect(branch.getAttribute("data-state")).toBe("recommended");
  await act(async () => { branch.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles:true })); });
  expect(choose).toHaveBeenLastCalledWith("0,0", "0,12");
  await act(async () => { host.querySelector('[data-plan-edge="0,12>12,12"]')!.dispatchEvent(new MouseEvent("click", { bubbles:true })); });
  expect(choose).toHaveBeenLastCalledWith("0,12", "12,12");
});
