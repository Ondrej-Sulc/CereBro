import { getBossPreview, permanentData } from "@cerebro/core/data/game-quests/permanent";
import type { QuestSummary } from "@cerebro/core/domain/game-quests";
import type { QuestPortrait } from "@/lib/game-quests/presentation";

export function questCardBosses(quest: QuestSummary, portraits: Record<string, QuestPortrait>) {
  return (getBossPreview(quest)?.bosses ?? []).map(boss => {
    const portrait = boss.champion ? portraits[boss.gameId] : undefined;
    return {
      tierId: boss.tierId,
      rarity: boss.rarity,
      name: portrait?.name ?? boss.champion?.name ?? boss.name,
      src: portrait?.imageUrl ?? (!boss.champion ? permanentData.nativePortraits[boss.gameId]?.url : null),
      color: portrait?.color ?? "#7891aa",
    };
  });
}
