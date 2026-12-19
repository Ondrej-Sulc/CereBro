// @vitest-environment jsdom
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type { Coordinate, QuestMap } from "@cerebro/core/domain/game-quests";
import type { ResolvedRoute } from "@/lib/explorer-planning/route-types";
import { QuestBoard } from "./quest-board";
import { questBoardGeometry } from "@cerebro/core/domain/game-quests/board";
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
function board(plan?: PlanMap) {
  return <QuestBoard map={map} portraits={{}} selected="0,0" pathIndex={0} plan={plan}
    onChoose={()=>{}} viewportRef={createRef<HTMLDivElement>()}/>;
}

let root: Root | undefined;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined; vi.unstubAllGlobals(); vi.restoreAllMocks();
});

it("describes the selected branches on the map in shared and editable plans only", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const host = document.createElement("div");
  root = createRoot(host);
  const render = (plan?: PlanMap) => act(async () => root!.render(board(plan)));
  const viewport = () => host.querySelector('[aria-label="Scrollable quest map"]')!;
  const shared = describePlanMap(map, route, {}, new Set(), vi.fn(), true);
  await render(shared);
  const id = viewport().getAttribute("aria-describedby");
  expect(id).toBeTruthy();
  const description = host.querySelector(`[id="${id}"]`)!;
  expect(description.classList.contains("sr-only")).toBe(true);
  expect(description.closest('[hidden],[aria-hidden="true"]')).toBeNull();
  expect(description.getAttribute("aria-live")).toBe("polite");
  expect(description.getAttribute("aria-atomic")).toBe("true");
  expect(description.textContent).toBe("Selected route. Fork, Left.");
  expect(host.querySelector("[data-plan-path]")).toBeNull();

  const right: ResolvedRoute = {
    ...route, choices: { "0,0": "12,0" }, nodes: ["0,0", "12,0", "12,12"], pathIndex: 0,
    availableNodes: [...route.availableNodes, "12,0"],
    availableEdges: [...route.availableEdges, { from: "0,0", to: "12,0" }, { from: "12,0", to: "12,12" }],
    sections: route.sections.map(section => section.kind === "shared" ? section : {
      ...section, options: section.options.map(option => ({ ...option, selected: option.id === "12,0", locked: false })),
    }),
  };
  await render(describePlanMap(map, right, {}, new Set(), vi.fn()));
  expect(viewport().getAttribute("aria-describedby")).toBe(id);
  expect(description.textContent).toBe("Selected route. Fork, Right.");
  expect(host.querySelector('[data-plan-path][aria-pressed="true"]')?.getAttribute("aria-label")).toBe("Fork · Right");

  await render(describePlanMap(map, { ...route, sections: [] }, {}, new Set(), vi.fn()));
  expect(viewport().hasAttribute("aria-describedby")).toBe(false);
  expect(host.contains(description)).toBe(false);
  await render();
  expect(viewport().hasAttribute("aria-describedby")).toBe(false);
  expect(host.querySelector(`[id="${id}"]`)).toBeNull();
});

it("selects paths on the first phone tap and ignores clicks left by drag and pinch",async () => {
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
    const drag = (name:string,x:number,pointerId=1) => {
      const event = new MouseEvent(name,{clientX:x,clientY:120,bubbles:true,button:0});
      Object.defineProperty(event,"pointerId",{value:pointerId});
      viewport.dispatchEvent(event);
    };
    await act(async () => {drag("pointerdown",140);drag("pointermove",80);drag("pointerup",80);});
    expect(viewport.setPointerCapture).toHaveBeenCalledWith(1);
    const chooseLeft = () => tap('[data-plan-edge="0,0>0,12"]');
    await chooseLeft();
    expect(choose).not.toHaveBeenCalled();
    await tap('[title="Show the whole map"]');
    expect(zoom()).toBeCloseTo(initial);
    await act(async () => {
      drag("pointerdown",130); drag("pointerdown",210,2);
      drag("pointerup",130); drag("pointerup",210,2);
    });
    await chooseLeft();
    expect(choose).not.toHaveBeenCalled();
    await act(async () => {drag("pointerdown",160);drag("pointerup",160);});
    await chooseLeft();
    expect(choose).toHaveBeenCalledExactlyOnceWith("0,0","0,12");
    expect(host.querySelector("[data-plan-expand],[data-plan-options],[data-plan-group],[data-plan-branch],dialog")).toBeNull();
    await tap('[data-plan-edge="0,0>12,0"]');
    expect(choose).toHaveBeenCalledOnce();
    expect(explain).toHaveBeenCalledWith(expect.stringMatching(/unavailable/));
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
  expect(host.querySelector('[data-plan-path][aria-disabled="true"]')?.getAttribute("aria-label")).toContain("Right");
  expect(host.querySelector('[data-plan-path][aria-pressed="true"]')?.getAttribute("aria-label")).toContain("required");
  expect(host.querySelector("[data-plan-group],[data-plan-expand],[data-plan-options],[data-plan-branch]")).toBeNull();
  expect(host.querySelectorAll("[data-plan-edge]")).toHaveLength(4);
  expect(JSON.stringify(map)).toBe(before);
  host.innerHTML = renderToString(board({ ...plan, readOnly:true }));
  expect(host.querySelector("[data-plan-edge], [data-plan-path]")).toBeNull();
});

it("routes clicks and keyboard activation through the exact directed branch", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const choose = vi.fn();
  const explain = vi.fn();
  const host = document.createElement("div");
  root = createRoot(host);
  await act(async () => root!.render(board(describePlanMap(map, route, {}, new Set(), choose,false,explain))));
  await act(async () => { host.querySelector('[data-plan-edge="0,0>12,0"]')!.dispatchEvent(new MouseEvent("click", {bubbles:true})); });
  expect(choose).not.toHaveBeenCalled();
  expect(explain).toHaveBeenCalledOnce();
  const branch = host.querySelector('[data-plan-path="0,0>0,12"]')!;
  expect(branch.closest('[aria-hidden=true]')).toBeNull();
  expect(branch.getAttribute("aria-label")).toContain("recommended");
  expect(branch.getAttribute("role")).toBe("button");
  expect(branch.getAttribute("tabindex")).toBe("0");
  expect(branch.getAttribute("d")).toContain("Q");
  expect(host.querySelectorAll("[data-plan-path]")).toHaveLength(2);
  await act(async () => { branch.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles:true })); });
  expect(choose).toHaveBeenLastCalledWith("0,0", "0,12");
  await act(async () => { branch.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles:true })); });
  expect(choose).toHaveBeenCalledTimes(2);
  await act(async () => { host.querySelector('[data-plan-edge="0,12>12,12"]')!.dispatchEvent(new MouseEvent("click", { bubbles:true })); });
  expect(choose).toHaveBeenLastCalledWith("0,12", "12,12");
});

it("uses the nearest visible portal even if a different stroke received the tap after zoom and pan", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  vi.stubGlobal("ResizeObserver",class { observe() {} disconnect() {} });
  const choose = vi.fn(), explain = vi.fn();
  const host = document.createElement("div");
  root = createRoot(host);
  await act(async () => root!.render(board(describePlanMap(map,route,{},new Set(),choose,false,explain))));
  const receiver = host.querySelector('[data-plan-edge="0,0>12,0"]')!;
  const scale = .24, left = 47, top = 105;
  // SVGMatrix exposes numeric coefficients in Chromium, without transformPoint.
  const camera = {a:scale, b:0, c:0, d:scale, e:left, f:top};
  Object.defineProperty(receiver.parentElement,"getScreenCTM",{value:() => camera});
  const pointer = (x:number,y:number) => act(async () => {
    receiver.dispatchEvent(new MouseEvent("click", {
      bubbles:true,detail:1,clientX:left+scale*x,clientY:top+scale*y,
    }));
  });
  const {point} = questBoardGeometry(map);
  const [x,y] = point(coordinates[0]), [x1,y1] = point(coordinates[2]);
  const t = .25, bend = .24*t*(1-t);
  await pointer(x+(x1-x)*t+(y1-y)*bend, y+(y1-y)*t-(x1-x)*bend);
  expect(choose).toHaveBeenCalledExactlyOnceWith("0,0","0,12");
  await pointer(x,y);
  expect(explain).toHaveBeenCalledWith(expect.stringMatching(/zoom in/i));
  camera.d = 0;
  await pointer(x,y);
  camera.d = scale;
  camera.e = Infinity;
  await pointer(x,y);
  expect(explain).toHaveBeenCalledOnce();
  expect(choose).toHaveBeenCalledOnce();
});
