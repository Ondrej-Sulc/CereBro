import { coordinateKey, type QuestMap } from "@cerebro/core/domain/game-quests";
import type { QuestSpawnRegionLayer } from "@cerebro/core/domain/game-quests/spawn-regions";

export function questRouteCounts(map: QuestMap, layer?: QuestSpawnRegionLayer) {
  const counts = new Map<number, number>();
  if (layer?.regions.length) {
    // mapDefenders counts each fixed placement or region once per matching path.
    for (const entry of [...map.encounters, ...layer.regions]) {
      for (const index of new Set(entry.pathIndices)) {
        counts.set(index, (counts.get(index) ?? 0) + 1);
      }
    }
    return counts;
  }

  // routeEncounters counts every placement on every visit to a coordinate.
  const placements = new Map<string, number>();
  for (const encounter of map.encounters) {
    const key = coordinateKey(encounter.coordinate);
    placements.set(key, (placements.get(key) ?? 0) + 1);
  }
  for (const path of map.paths) {
    if (counts.has(path.index)) continue; // routeEncounters uses the first matching path.
    let count = 0;
    for (const step of path.coordinates) count += placements.get(coordinateKey(step)) ?? 0;
    counts.set(path.index, count);
  }
  return counts;
}
