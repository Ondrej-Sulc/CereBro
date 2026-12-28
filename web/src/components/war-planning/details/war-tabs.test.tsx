// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { WarMapType } from "@prisma/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { warNodesData, warNodesDataBig } from "@cerebro/core/data/war-planning/nodes-data";
import type { WarPlacement } from "@cerebro/core/data/war-planning/types";
import { getMapHistoricalCounters } from "@/app/planning/history-actions";
import { WarTabs } from "./war-tabs";

// Keep the real map and its lifecycle. Only replace Konva's drawing surface.
const view = vi.hoisted(() => ({ size: { width: 666, height: 630 } }));
vi.mock("../hooks/use-canvas-size", () => ({ useCanvasSize: () => view.size }));
vi.mock("../war-map/map-background", () => ({ WarMapBackground: () => null }));
vi.mock("../war-map/canvas-node", () => ({ CanvasNode: () => null }));
vi.mock("@/lib/observability/client", () => ({ captureClientException: vi.fn() }));
vi.mock("@/app/planning/history-actions", () => ({ getMapHistoricalCounters: vi.fn() }));

function makeStage() {
  let zoom = 1;
  let offset = { x: 0, y: 0 };
  return {
    width: () => view.size.width, height: () => view.size.height,
    scaleX: () => zoom, scale: (next: { x: number }) => { zoom = next.x; },
    x: () => offset.x, y: () => offset.y,
    position: (next?: typeof offset) => {
      if (next) offset = { ...next };
      return offset;
    },
    to: ({ x, y }: typeof offset) => { offset = { x, y }; },
    batchDraw: vi.fn(),
  };
}

let stage: ReturnType<typeof makeStage>;
vi.mock("react-konva", async () => {
  const { useImperativeHandle, useState } = await import("react");
  return {
    Stage({ ref, children }: { ref: React.Ref<unknown>; children: React.ReactNode }) {
      const [instance] = useState(makeStage);
      useImperativeHandle(ref, () => { stage = instance; return instance; }, [instance]);
      return <div data-stage="">{children}</div>;
    },
    Layer: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  };
});

let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  view.size = { width: 666, height: 630 };
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const noop = () => {};
it("requests map counters for placed defenders only when history is enabled", async () => {
  vi.mocked(getMapHistoricalCounters).mockResolvedValueOnce({});
  const fights = [
    { type: "defense", node: { nodeNumber: 1 }, defenderId: 55 },
    { type: "defense", node: { nodeNumber: 2 }, defenderId: null },
  ] as WarPlacement[];
  act(() => root.render(<WarTabs
    activeTab="bg1" isFullscreen={false} loadingFights={false} currentFights={fights}
    mapType={WarMapType.STANDARD} selectedNodeId={null} activeTactic={null} highlightedPlayerId={null}
    historyContext={{ warTier: 2, allianceId: "alliance", mapType: WarMapType.STANDARD }}
    historyFilters={{ onlyCurrentTier: true, onlyAlliance: true, minSeason: 60 }}
    onNodeClick={noop} onToggleFullscreen={noop}
  />));
  expect(getMapHistoricalCounters).not.toHaveBeenCalled();
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Historical counters"]')!.click());
  expect(getMapHistoricalCounters).toHaveBeenCalledWith([{ nodeNumber: 1, defenderId: 55 }], {
    minTier: 2, maxTier: 2, allianceId: "alliance", minSeason: 60, mapType: WarMapType.STANDARD,
  });
});

function render(bg: number, selectedNodeId: number | null, loading = false, mapType: WarMapType = WarMapType.STANDARD) {
  const props = {
    activeTab: "bg" + bg, isFullscreen: false, loadingFights: loading,
    currentFights: [], warId: "war", mapType, selectedNodeId, activeTactic: null, highlightedPlayerId: null,
    historyFilters: { onlyCurrentTier: false, onlyAlliance: false, minSeason: undefined },
    onNodeClick: noop, onToggleFullscreen: noop,
  };
  act(() => root.render(<WarTabs {...props} />));
}

function expectCentered(node: { x: number; y: number }) {
  expect(stage.x() + node.x * stage.scaleX()).toBeCloseTo(view.size.width / 2);
  expect(stage.y() + node.y * stage.scaleX()).toBeCloseTo(view.size.height / 2);
}

it.each([[WarMapType.STANDARD, 34, warNodesData], [WarMapType.BIG_THING, 6, warNodesDataBig]] as const)(
  "centers a %s deep link at its actual zoom and keeps it centered during sidebar resize",
  (mapType, node, nodes) => {
    render(2, node, false, mapType);
    const target = nodes.find(n => n.id === node)!;
    expectCentered(target);
    view.size = { width: 350, height: 280 };
    render(2, node, false, mapType);
    expectCentered(target);
  }
);

it("preserves the manually panned and zoomed map through loading and BG changes with the editor open", () => {
  render(2, null);
  render(2, 34);
  const original = stage;
  stage.scale({ x: 1.25 });
  stage.position({ x: -1800, y: -1700 });
  for (const bg of [1, 3, 2]) {
    render(bg, 34, true);
    expect(document.querySelector("[data-stage]")).not.toBeNull();
    render(bg, 34);
    expect(stage).toBe(original);
    expect(stage.scaleX()).toBe(1.25);
    expect(stage.position()).toEqual({ x: -1800, y: -1700 });
  }
  render(2, 25);
  expectCentered(warNodesData.find(n => n.id === 25)!);
});


it("keeps an in-progress pan aimed at the same node while the sidebar opens and the BG changes", () => {
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { frames.set(++id, cb); return id; });
  vi.stubGlobal("cancelAnimationFrame", (key: number) => frames.delete(key));
  const tick = (time: number) => {
    const callbacks = Array.from(frames.values());
    frames.clear();
    act(() => callbacks.forEach(callback => callback(time)));
  };
  render(1, null);
  render(1, 34);
  tick(performance.now() + 60);
  view.size = { width: 424, height: 525 };
  render(2, 34, true);
  tick(performance.now() + 320);
  render(2, 34);
  expectCentered(warNodesData.find(n => n.id === 34)!);
  render(2, 27);
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!.click());
  const scale = stage.scaleX();
  tick(performance.now() + 450);
  expectCentered(warNodesData.find(n => n.id === 34)!);
  expect(stage.scaleX()).toBe(scale);
});

it.each([[WarMapType.STANDARD, 50], [WarMapType.BIG_THING, 10]] as const)(
  "offers only playable nodes in the %s jump menu", async (type, count) => {
    render(1, 6, false, type);
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Go to node"]')!.click());
    const options = document.querySelectorAll<HTMLButtonElement>("[data-assignment]");
    expect(options).toHaveLength(count);
    expect(options[5].getAttribute("aria-current")).toBe("true");
    stage.position({ x: 0, y: 0 });
    await act(async () => options[5].click());
    expect(document.querySelector("[data-assignment]")).toBeNull();
    expectCentered((type === WarMapType.STANDARD ? warNodesData : warNodesDataBig).find(n => n.id === 6)!);
  }
);

it("keeps the fitted overview in view through a resize and ignores the BG when zooming", () => {
  render(2, null);
  view.size = { width: 330, height: 370 };
  render(2, null);
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Fit map"]')!.click());
  const fit = stage.scaleX();
  for (const point of warNodesData) {
    expect(stage.x() + point.x * fit).toBeGreaterThan(0);
    expect(stage.x() + point.x * fit).toBeLessThan(view.size.width);
    expect(stage.y() + point.y * fit).toBeGreaterThan(0);
    expect(stage.y() + point.y * fit).toBeLessThan(view.size.height);
  }
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!.click());
  render(3, null, true);
  expect(stage.scaleX()).toBeGreaterThan(fit);
});
