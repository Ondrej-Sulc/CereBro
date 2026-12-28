import type { QuestApplication, QuestMap, QuestTile } from "@cerebro/core/domain/game-quests";

export type ApplicationBody = Omit<QuestApplication, "id">;
export type ApplicationRef = [id: string, bodyIndex: number];
type PackedTile = Omit<QuestTile, "applications"> & { applications: ApplicationRef[] };
export type QuestMapTransport = QuestMap | (Omit<QuestMap, "tiles"> & {
  tiles: PackedTile[];
  applicationBodies: ApplicationBody[];
});

export function unpackQuestMap(payload: QuestMapTransport): QuestMap {
  if (!("applicationBodies" in payload)) return payload;
  const { applicationBodies, tiles, ...map } = payload;
  return {
    ...map,
    tiles: tiles.map(tile => ({
      ...tile,
      applications: tile.applications.map(([id, index]) => {
        const body = applicationBodies[index];
        if (!body) throw new Error(`Missing quest application body for ${id}`);
        return { id, ...body };
      }),
    })),
  };
}
