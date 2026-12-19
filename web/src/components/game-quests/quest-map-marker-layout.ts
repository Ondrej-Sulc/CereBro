import { coordinateKey, type QuestMap } from "@cerebro/core/domain/game-quests";
import { questEncounterIsBoss } from "@cerebro/core/domain/game-quests/boss-display";
import { questMarkerScales, type QuestMarkerFootprint } from "@cerebro/core/domain/game-quests/marker-scale";
import type { QuestSpawnRegionLayer } from "@cerebro/core/domain/game-quests/spawn-regions";
import type { QuestMapFeatureLocation } from "@/lib/game-quests/map-features";
import { questGateMarkerHeight, questGateMarkerWidth } from "./quest-gate-marker";
import type { regionBoardGeometry } from "./quest-spawn-region-presentation";

export const PORTRAIT_RADIUS = 25;
export const PORTRAIT_RING = PORTRAIT_RADIUS + 2;
// Leave space between the rims for the rarity label below each defender.
const DEFENDER_SPACE = PORTRAIT_RING + 5;
const PREFERRED_SCALE = 24 / PORTRAIT_RING;

/** Keep a status badge inside its defender's share of the gap, including its stroke. */
export function questMapCornerBadge(unit: number, reach = Infinity) {
  const radius = Math.min(26, reach * .38, Math.max(5.5, 8 * unit));
  const distance = Math.min(PORTRAIT_RING + Math.min(radius * .3, 5), reach - radius * 1.1);
  return { radius, distance };
}

/** Share actual slot extents between drawing, hit targets and collision sizing. */
export function questMapFeatureDimensions(location: QuestMapFeatureLocation) {
  const gate = location.gates[0];
  const slots: [string, number][] = [];
  if (gate) slots.push(["gate", questGateMarkerWidth(gate) + 10]);
  // Quantity labels may extend to 80 units even when the artwork is narrower.
  if (location.pickups.some(pickup => pickup.rewards.length)) slots.push(["reward", 80]);
  if (location.chests?.length) slots.push(["chest", 58]);
  if (location.swaps?.length) slots.push(["swap", 56]);
  const width = Math.max(56, slots.reduce((sum, [,width]) => sum + width, 0) + Math.max(0, slots.length - 1) * 6);
  const height = gate ? Math.max(58, questGateMarkerHeight(gate)) + 20 : 78;
  const positions = new Map<string, number>();
  let left = -width / 2;
  for (const [slot, slotWidth] of slots) {
    positions.set(slot, left + slotWidth / 2);
    left += slotWidth + 6;
  }
  return { width, height, positions, radius: Math.hypot(width / 2, height / 2 + 1) };
}

const separation = (a: QuestMarkerFootprint, b: QuestMarkerFootprint) => Math.hypot(a.x - b.x, a.y - b.y);

/** Reserve the same disc for every defender before allocating spare room to map features. */
function fitPortraits(
  footprints: Map<string, QuestMarkerFootprint>, portraits: Set<string>, rewards: Set<string>,
  zoom: number, board: { width: number; height: number },
) {
  const markers = [...footprints.values()];
  const defenders = markers.filter(marker => portraits.has(marker.id));
  const features = markers.filter(marker => !portraits.has(marker.id));
  const edge = ({ x, y }: QuestMarkerFootprint) => Math.min(x, y, board.width - x, board.height - y);
  let clearance = Infinity;
  for (const [index, defender] of defenders.entries()) {
    clearance = Math.min(clearance, edge(defender) * DEFENDER_SPACE / defender.radius);
    for (let j = 0; j < index; j++) {
      clearance = Math.min(clearance, separation(defender, defenders[j]) / 2);
    }
  }

  // An isolated pickup can sit almost on a defender (e.g. The Crucible).
  // Allow the graphic and its hit box to move together by at most 16 board
  // units, still covering the native point. Never move a defender or path.
  const neighbors = features.map(feature => {
    let nearest: QuestMarkerFootprint | undefined, distance = Infinity;
    for (const defender of defenders) {
      const gap = separation(defender, feature);
      if (gap < distance) { distance = gap; nearest = defender; }
    }
    let allowance = 0;
    if (nearest && rewards.has(feature.id)) {
      allowance = Math.min(16, edge(feature) - feature.radius);
      for (const other of markers) {
        if (other !== feature && other !== nearest) {
          allowance = Math.min(allowance, (separation(feature, other) - distance) / 2);
        }
      }
    }
    // Keep at least half the native icon size wherever the native layout allows it.
    const reserve = feature.radius / 2;
    clearance = Math.min(clearance, distance + Math.max(0, allowance) - reserve);
    return { feature, nearest, distance, reserve };
  });
  const preferred = Number.isFinite(zoom) && zoom > 0 ? PREFERRED_SCALE / zoom : 1;
  const scale = Math.max(1, Math.min(6, preferred, clearance / DEFENDER_SPACE));
  const space = scale * DEFENDER_SPACE;
  const featurePositions = new Map<string, readonly [number, number]>();
  for (const { feature, nearest, distance, reserve } of neighbors) {
    if (!nearest || distance <= 0 || !rewards.has(feature.id) || scale === 1) continue;
    const shift = space + reserve - distance;
    if (shift < .01) continue;
    const x = feature.x + (feature.x - nearest.x) * shift / distance;
    const y = feature.y + (feature.y - nearest.y) * shift / distance;
    featurePositions.set(feature.id, [x, y]);
    footprints.set(feature.id, { ...feature, x, y });
  }

  const scales = questMarkerScales([...footprints.values()], zoom, board);
  for (const defender of defenders) scales.set(defender.id, scale);
  let portraitReach = Math.min(40, clearance / scale);
  for (const { feature, distance } of neighbors) {
    const gap = featurePositions.has(feature.id) ? space + feature.radius / 2 : distance;
    const room = Math.min(edge(feature), gap - space) / feature.radius;
    const featureScale = Math.min(scales.get(feature.id)!, Math.max(.1, room));
    scales.set(feature.id, featureScale);
    portraitReach = Math.min(portraitReach, (gap - feature.radius * featureScale) / scale);
  }
  return { scales, featurePositions, portraitScale: scale, portraitReach: Math.max(PORTRAIT_RING + 4, portraitReach) };
}

/** One footprint per native location: co-located badges grow with their portrait. */
export function questMapMarkerLayout(map: QuestMap, board: ReturnType<typeof regionBoardGeometry>, locations: readonly QuestMapFeatureLocation[], zoom: number, layer?: QuestSpawnRegionLayer) {
  const footprints = new Map<string, QuestMarkerFootprint>();
  const put = (key: string, x: number, y: number, radius: number) => {
    const fullRadius = Math.max(footprints.get(key)?.radius ?? 0, radius);
    footprints.set(key, {id:key, x, y, radius:fullRadius, preferredRadius:fullRadius * PREFERRED_SCALE});
  };
  for (const encounter of map.encounters) {
    const [x,y] = board.point(encounter.coordinate);
    put(coordinateKey(encounter.coordinate), x, y, questEncounterIsBoss(map, encounter) ? 41 : 36);
  }
  for (const region of layer?.regions ?? []) {
    const [x,y] = board.point(region.anchor);
    put(coordinateKey(region.anchor), x, y, 36);
  }
  const portraits = new Set(footprints.keys()), rewards = new Set<string>();
  for (const location of locations) {
    const key = coordinateKey(location.coordinate), [x,y] = board.point(location.coordinate);
    // Compact badges are offset (37,35), scaled .65, and share the parent's transform.
    const featureRadius = questMapFeatureDimensions(location).radius;
    const radius = footprints.has(key) ? Math.hypot(37,35) + featureRadius * .65 : featureRadius;
    put(key, x, y, radius);
    if (location.pickups.length && !location.gates.length && !location.swaps?.length && !location.chests?.length) rewards.add(key);
  }
  const destinations = new Set(board.edges.filter(edge=>edge.portal).map(edge=>coordinateKey(edge.to)));
  for (const tile of map.tiles) {
    const key = coordinateKey(tile.coordinate);
    const portal = Boolean(tile.portals.length || tile.randomPortal || destinations.has(key));
    if (!tile.start && !portal) continue;
    rewards.delete(key);
    const [x,y] = board.point(tile.coordinate);
    put(key, x, y, portal ? (footprints.get(key)?.radius ?? 20) + 10 : 29);
  }
  const layout = fitPortraits(footprints, portraits, rewards, zoom, board);
  const radii = new Map([...footprints].map(([key, marker])=>[key, marker.radius * (layout.scales.get(key) ?? 1)]));
  const obstacles = [...footprints.values()].map(marker=>({x:marker.x,y:marker.y,radius:radii.get(marker.id)!}));
  return { ...layout, radii, obstacles };
}
