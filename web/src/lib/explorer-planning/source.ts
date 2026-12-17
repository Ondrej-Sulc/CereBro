/** Server entry point. The interactive map and mutation validator share the
 * same projection. Keep the catalog, raw readers and roster lookups off the client. */
import { projectQuestSource, projectTowerSource } from "./graph";
import type { PlanSource, PlanSourceRef } from "./route-types";

export async function loadPlanSource(ref: PlanSourceRef): Promise<PlanSource | null> {
  if (ref.kind === "tower") {
    const { getTowerBlockView } = await import("../game-towers/reader");
    const view = await getTowerBlockView(ref.towerId, ref.blockNumber);
    return view ? projectTowerSource(view) : null;
  }
  if (ref.kind !== "quest") return null;
  const { findQuest, loadQuestMap } = await import("@cerebro/core/data/game-quests");
  const quest = findQuest(ref.questId);
  if (!quest) return null;
  const map = await loadQuestMap(quest.id);
  if (!map) return null;
  const [{ loadQuestSpawnRegions }, { loadQuestPortraits }] = await Promise.all([
    import("@cerebro/core/data/game-quests/spawn-regions"),
    import("../game-quests/champions"),
  ]);
  const [regions, portraits] = await Promise.all([loadQuestSpawnRegions(map), loadQuestPortraits(map)]);
  return projectQuestSource(quest, map, portraits, regions);
}
