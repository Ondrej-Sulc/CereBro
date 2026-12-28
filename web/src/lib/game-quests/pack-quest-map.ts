import { isDeepStrictEqual } from "node:util";
import type { QuestMap } from "@cerebro/core/domain/game-quests";
import type { ApplicationBody, ApplicationRef, QuestMapTransport } from "./map-transport";

/** Only pack the explorer prop. Small maps can go straight through Flight. */
export function packQuestMap(map: QuestMap): QuestMapTransport {
  const count = map.tiles.reduce((sum, tile) => sum + tile.applications.length, 0);
  if (count < 256) return map;

  const lastIndex = new Map<string, number>();
  const applicationBodies: ApplicationBody[] = [];
  const tiles = [];
  for (const tile of map.tiles) {
    const applications: ApplicationRef[] = [];
    for (const { id, ...body } of tile.applications) {
      // Check one likely match per occurrence. Only complete equality allows
      // sharing, even for the same effect, source and target.
      const key = `${body.effectId}:${body.sourceCoordinate}:${body.sourceType}:${body.target}`;
      let index = lastIndex.get(key);
      if (index === undefined || !isDeepStrictEqual(applicationBodies[index], body)) {
        // Stop early on mostly unique maps, where references add overhead.
        if (applicationBodies.length >= Math.floor(count / 2)) return map;
        index = applicationBodies.length;
        lastIndex.set(key, index);
        applicationBodies.push(body);
      }
      applications.push([id, index]);
    }
    tiles.push({ ...tile, applications });
  }
  return { ...map, tiles, applicationBodies };
}
