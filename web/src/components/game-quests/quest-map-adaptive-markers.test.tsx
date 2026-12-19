// @vitest-environment jsdom
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { loadQuestMap } from "@cerebro/core/data/game-quests";
import { loadQuestSpawnRegions } from "@cerebro/core/data/game-quests/spawn-regions";
import { questBoardGeometry } from "@cerebro/core/domain/game-quests/board";
import { projectQuestMapFeatures } from "@/lib/game-quests/map-features";
import { QuestBoard } from "./quest-board";
import { questMapCornerBadge, questMapMarkerLayout } from "./quest-map-marker-layout";
import { QuestMapWaypoint } from "./quest-map-waypoint";
import { regionBoardGeometry } from "./quest-spawn-region-presentation";

let root: Root | undefined;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

function mockViewport(width: number, height: number) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(height);
  HTMLElement.prototype.scrollTo = vi.fn();
}

it.each(["realm3", "me_crucible_ch02_q02", "p01_ch01_q04"])("protects the native centers and nearby hit areas on %s", async id => {
  const map = (await loadQuestMap(id))!, layer = await loadQuestSpawnRegions(map);
  const board = regionBoardGeometry(map, layer), features = projectQuestMapFeatures(map);
  const anchors = [...map.encounters.map(e => e.coordinate), ...(layer?.regions ?? []).map(r => r.anchor)];
  const centers = new Set(anchors.map(coordinate => String(board.point(coordinate))));
  for (const zoom of [Math.min(354 / board.width, 380 / board.height), .5, 1, 2.5]) {
    const layout = questMapMarkerLayout(map, board, features, zoom, layer);
    const { portraitScale, portraitReach } = layout;
    const badge = questMapCornerBadge(1 / (zoom * portraitScale), portraitReach);
    expect(badge.distance + badge.radius * 1.1).toBeLessThanOrEqual(portraitReach + 1e-6);
    const reach = portraitScale * portraitReach;
    const obstacles = layout.obstacles.filter(marker => !centers.has(`${marker.x},${marker.y}`));
    for (const [index, anchor] of anchors.entries()) {
      const [x,y] = board.point(anchor);
      expect(layout.scales.get(String(anchor))).toBe(portraitScale);
      expect(Math.min(x, y, board.width - x, board.height - y)).toBeGreaterThanOrEqual(36 * portraitScale - 1e-6);
      const other = anchors.slice(index + 1).map(coordinate => {
        const [u,v] = board.point(coordinate);
        return Math.hypot(u - x, v - y) - reach;
      });
      const gaps = obstacles.map(marker => Math.hypot(x - marker.x, y - marker.y) - marker.radius);
      expect(Math.min(...other, ...gaps)).toBeGreaterThanOrEqual(reach - 1e-6);
    }
    for (const feature of features) {
      const shifted = layout.featurePositions.get(String(feature.coordinate));
      if (!shifted) continue;
      const [x,y] = board.point(feature.coordinate);
      expect(Math.hypot(shifted[0] - x, shifted[1] - y)).toBeLessThanOrEqual(16 + 1e-6);
    }
  }
});

it("keeps a native-size portal target next to an Act 6 defender even at phone fit", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const map = (await loadQuestMap("a06_ch02_q02"))!, board = questBoardGeometry(map);
  const portal = map.tiles.find(tile => String(tile.coordinate) === "8,30")!;
  const [x,y] = board.point(portal.coordinate), choose = vi.fn();
  const host = document.createElement("div");
  document.body.append(host); root = createRoot(host);
  for (const zoom of [.259, 1, 2.5]) {
    const layout = questMapMarkerLayout(map, board, projectQuestMapFeatures(map), zoom);
    await act(async () => root!.render(<svg><QuestMapWaypoint tile={portal} x={x} y={y} label="Portal" active
      selected={false} portalTarget markerScale={layout.scales.get("8,30")} onChoose={choose}/></svg>));
    const hit = host.querySelector('[data-map-waypoint="portal"] > circle[pointer-events="all"]')!;
    expect(["cx", "cy", "r"].map(key => Number(hit.getAttribute(key)))).toEqual([x, y, 26]);
    await act(async () => hit.dispatchEvent(new MouseEvent("click", { bubbles:true })));
  }
  expect(choose).toHaveBeenCalledTimes(3);
});

it.each(["me_crucible_ch02_q02", "eq_labyrinth"])("draws every defender at one size through fit and zoom on %s", async id => {
  mockViewport(456, 450);
  const map = (await loadQuestMap(id))!, layer = await loadQuestSpawnRegions(map);
  const host = document.createElement("div");
  document.body.append(host); root = createRoot(host);
  const portraits = Object.fromEntries(map.encounters.map(e => [e.gameId, {
    nativeGameId: e.gameId, name: e.name, imageUrl: "/game-quests/permanent-art/portrait.webp",
    color: "#bdefff", className: "Tech", href: null,
  }]));
  const encounterIds = new Set(map.encounters.map(e => e.id));
  const plan = layer ? undefined : {
    coordinates: map.paths[0].coordinates, assigned: encounterIds, encounters: encounterIds,
    finish: map.encounters.at(-1)!.id, finishNode: null, routeDescription: null,
    availableEdges: new Set<string>(), requiredEdges: new Set<string>(), recommendedEdges: new Set<string>(),
    branches: [], onAmbiguous: vi.fn(), onEdge: vi.fn(), readOnly: false,
  };
  const choose = vi.fn();
  await act(async () => root!.render(<QuestBoard map={map} portraits={portraits} selected={map.encounters[0].coordinate.join(",")}
    spawnRegions={layer} onChooseRegion={vi.fn()} plan={plan} pathIndex={0} onChoose={choose} viewportRef={createRef<HTMLDivElement>()}
    featureLocations={projectQuestMapFeatures(map)}/>));
  const assertUniform = () => {
    const images = [...host.querySelectorAll("[data-map-portrait], [data-region-portrait]")];
    expect(images).toHaveLength(map.encounters.length + (layer?.regions.length ?? 0));
    const scales = new Set(images.map(image => image.closest("[data-marker-scale]")!.getAttribute("data-marker-scale")));
    expect(scales.size).toBe(1);
    for (const image of images) {
      expect(image.getAttribute("width")).toBe("50");
      expect(image.getAttribute("height")).toBe("50");
      const clipId = image.getAttribute("clip-path")!.slice(5, -1);
      expect(document.getElementById(clipId)?.querySelector("circle")?.getAttribute("r")).toBe("25");
    }
    return Number([...scales][0]) * 50 * Number(host.querySelector("[data-zoom]")!.getAttribute("data-zoom"));
  };
  const fitted = assertUniform();
  if (!layer) {
    expect(fitted).toBeGreaterThan(20);
    const emblem = host.querySelector("[data-map-boss-emblem]")!;
    expect(Number(emblem.getAttribute("data-radius"))).toBeLessThan(15);
    expect(host.querySelectorAll("[data-planned-fight]")).toHaveLength(64);
    expect(host.querySelectorAll('[data-planned-fight] [fill="#fbcc78"]')).toHaveLength(1);
    const reward = host.querySelector('[data-map-feature][data-coordinate="33,31"]')!;
    const target = reward.querySelector('rect[pointer-events="all"]')!;
    expect(Number(target.getAttribute("width"))).toBeGreaterThanOrEqual(80);
    expect(Number(target.getAttribute("height"))).toBeGreaterThanOrEqual(78);
    expect(reward.getAttribute("transform")).not.toContain("scale");
    await act(async () => target.dispatchEvent(new MouseEvent("click", { bubbles:true })));
    expect(choose).toHaveBeenLastCalledWith([33,31]);
  }
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!.click());
  expect(assertUniform()).toBeGreaterThan(fitted);
});

it("enlarges sparse-map portraits and features at fit, preserving centers, labels and selection while zooming", async () => {
  mockViewport(1200, 760);
  const map = (await loadQuestMap("me_mausoleum_ch01_q02"))!;
  const original = JSON.stringify(map), board = questBoardGeometry(map), features = projectQuestMapFeatures(map);
  const choose = vi.fn(), host = document.createElement("div");
  document.body.append(host); root = createRoot(host);
  const encounter = map.encounters[0];
  await act(async () => root!.render(<QuestBoard map={map} portraits={{}} selected={encounter.coordinate.join(",")} pathIndex={0}
    onChoose={choose} viewportRef={createRef<HTMLDivElement>()} featureLocations={features}/>));
  const zoom = () => Number(host.querySelector("[data-zoom]")!.getAttribute("data-zoom"));
  expect(zoom()).toBeLessThan(.6);
  const marker = host.querySelector(`[data-map-encounter="${encounter.id}"]`)!;
  expect(Number(marker.getAttribute("data-marker-scale"))).toBeGreaterThan(1.5);
  const [x,y] = board.point(encounter.coordinate);
  const scaled = marker.querySelector("[data-map-marker-visual]")!;
  expect(scaled.getAttribute("transform")).toContain(`translate(${x} ${y}) scale(`);
  expect(marker.querySelector("[data-map-hit-target]")!.closest("[data-map-marker-visual]")).toBe(scaled);
  expect(marker.querySelector("[data-map-nameplate]")!.closest("[data-map-marker-visual]")).toBeNull();
  const pickup = host.querySelector('[data-map-feature][data-coordinate="4,15"]')!;
  expect(Number(pickup.getAttribute("data-marker-scale"))).toBeGreaterThan(1);
  await act(async () => pickup.dispatchEvent(new KeyboardEvent("keydown", {key:"Enter", bubbles:true})));
  expect(choose).toHaveBeenLastCalledWith([4,15]);
  const transitPath = host.querySelector('[data-map-junctions] path')!;
  const transitGeometry = transitPath.getAttribute('d');
  expect(transitGeometry).toBeTruthy();
  const plus = host.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!;
  for (let step=0; zoom()<1 && step<10; step++) await act(async () => plus.click());
  expect(zoom()).toBeGreaterThanOrEqual(1);
  expect(marker.getAttribute("data-marker-scale")).toBe("1");
  expect(pickup.getAttribute("data-marker-scale")).toBe("1");
  expect(host.querySelector('[data-map-junctions] path')).toBe(transitPath);
  expect(transitPath.getAttribute('d')).toBe(transitGeometry);
  expect(host.querySelectorAll("[data-map-encounter]")).toHaveLength(map.encounters.length);
  expect(JSON.stringify(map)).toBe(original);
}, 60000);
