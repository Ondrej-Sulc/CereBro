import { mapLoaders } from "./map-loaders";
import { permanentMapLoaders } from "./permanent-map-loaders";
import { progressedMapLoaders } from "./progressed-map-loaders.js";
import { act10MapLoaders } from "./act10-map-loaders.js";
import { withApplicationIcons } from "./application-icons";
import { withAct10Modifiers } from "./act10-modifiers";
import { withQuestBossDisplay } from "./boss-display";
import { withQuestMapFeatures } from "./map-features";
import { withQuestDetails } from "./quest-details";
import { withQuestSwapPoints } from "./swap-points";
import type { QuestSummary, QuestMap } from "../../domain/game-quests";

export async function loadPublicQuestMap(quest: QuestSummary): Promise<QuestMap | undefined> {
  const { id } = quest;
  if (Object.hasOwn(act10MapLoaders,id)) {
    const map = (await act10MapLoaders[id]()).default as unknown as QuestMap;
    if (map.questId !== id || map.mapId !== quest.mapId || map.sourceHash !== quest.mapSourceHash) throw new Error("Act 10 source mismatch");
    return withQuestSwapPoints(withQuestDetails(withQuestMapFeatures(withQuestBossDisplay(withAct10Modifiers(withApplicationIcons(map))))));
  }
  if (Object.hasOwn(progressedMapLoaders,id)) {
    const map = (await progressedMapLoaders[id as keyof typeof progressedMapLoaders]()).default as unknown as QuestMap;
    if (map.questId !== id || map.mapId !== quest.mapId || map.sourceHash !== quest.mapSourceHash) throw new Error("Quest map source mismatch");
    return withQuestSwapPoints(withQuestDetails(withQuestMapFeatures(withQuestBossDisplay(withApplicationIcons(map)))));
  }
  if (Object.hasOwn(permanentMapLoaders,id)) return withQuestSwapPoints(withQuestDetails(withQuestMapFeatures(withQuestBossDisplay(withApplicationIcons((await permanentMapLoaders[id as keyof typeof permanentMapLoaders]()).default as unknown as QuestMap)))));
  if (!Object.hasOwn(mapLoaders, id)) return undefined;
  return withQuestSwapPoints(withQuestDetails(withQuestMapFeatures(withQuestBossDisplay(withApplicationIcons((await mapLoaders[id as keyof typeof mapLoaders]()).default as unknown as QuestMap)))));
}
