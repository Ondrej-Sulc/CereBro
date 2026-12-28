import type { QuestApplication, QuestMap, QuestTile } from "@cerebro/core/domain/game-quests";

type ApplicationBody = Omit<QuestApplication, "id">;
type ApplicationRef = [id: string, bodyIndex: number];
type PackedTile = Omit<QuestTile, "applications"> & { applications: ApplicationRef[] };
export type QuestMapTransport = QuestMap | (Omit<QuestMap, "tiles"> & {
  tiles: PackedTile[];
  applicationBodies: ApplicationBody[];
});

/** Only pack the explorer prop. Small maps can go straight through Flight. */
export function packQuestMap(map: QuestMap): QuestMapTransport {
  const count = map.tiles.reduce((sum, tile) => sum + tile.applications.length, 0);
  if (count < 256) return map;

  const indices = new Map<string, number>();
  const applicationBodies: ApplicationBody[] = [];
  const tiles = map.tiles.map(tile => ({
    ...tile,
    applications: tile.applications.map(({ id, ...body }): ApplicationRef => {
      // These are JSON records. The same effect can have different targets,
      // parameters, source coordinates, icons or definition links.
      const key = JSON.stringify(body);
      let index = indices.get(key);
      if (index === undefined) {
        index = applicationBodies.length;
        indices.set(key, index);
        applicationBodies.push(body);
      }
      return [id, index];
    }),
  }));
  // Avoid paying for both a dictionary and references on mostly unique maps.
  return applicationBodies.length > count / 2 ? map : { ...map, tiles, applicationBodies };
}

export function unpackQuestMap(payload: QuestMapTransport): QuestMap {
  if (!("applicationBodies" in payload)) return payload;
  const { applicationBodies, tiles, ...map } = payload;
  return {
    ...map,
    tiles: tiles.map(tile => ({
      ...tile,
      applications: tile.applications.map(([id, index]) => ({ id, ...applicationBodies[index] })),
    })),
  };
}
