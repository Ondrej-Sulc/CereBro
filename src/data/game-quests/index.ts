import type { QuestMap } from "../../domain/game-quests";
import { findQuest } from "./readers";

export { findQuest, isArchivedQuest, questCatalog, searchQuests, findChampionEncounters, hasChampionEncounters } from "./readers";

export async function loadQuestMap(id: string): Promise<QuestMap | undefined> {
  const quest = findQuest(id);
  if (!quest) return undefined;
  const { loadPublicQuestMap } = await import("./map-reader.js");
  return loadPublicQuestMap(quest);
}
