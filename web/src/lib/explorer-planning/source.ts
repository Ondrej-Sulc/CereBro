/** Server entry point. The interactive map and mutation validator share the
 * same projection. Keep the catalog, raw readers and roster lookups off the client. */
import { projectQuestSource, projectTowerSource } from "./graph";
import type { PlanSource, PlanSourceRef } from "./route-types";

export async function loadPlanSource(ref: PlanSourceRef, { portraits = true } = {}): Promise<PlanSource | null> {
  if (ref.kind === "tower") {
    const { getTowerBlockView, getTowerBlockData } = await import("../game-towers/reader");
    const read = portraits ? getTowerBlockView : getTowerBlockData;
    const view = await read(ref.towerId, ref.blockNumber);
    return view ? projectTowerSource(view) : null;
  }
  if (ref.kind !== "quest") return null;
  const { findQuest, loadQuestMap } = await import("@cerebro/core/data/game-quests");
  const quest = findQuest(ref.questId);
  if (!quest) return null;
  const map = await loadQuestMap(quest.id);
  if (!map) return null;
  const [regions, images] = await Promise.all([
    import("@cerebro/core/data/game-quests/spawn-regions").then(m => m.loadQuestSpawnRegions(map)),
    portraits ? import("../game-quests/champions").then(m => m.loadQuestPortraits(map)) : {},
  ]);
  return projectQuestSource(quest, map, images, regions);
}
