import type { QuestMap } from "@cerebro/core/domain/game-quests";
import type { QuestSpawnRegionLayer } from "@cerebro/core/domain/game-quests/spawn-regions";
import type { QuestMapFeatureLocation } from "@/lib/game-quests/map-features";
import type { QuestPortrait } from "@/lib/game-quests/presentation";
import type { TowerModifierView } from "@/lib/game-towers";
import type { PlanGuide } from "@/lib/explorer-planning/guide-types";
import type { PlanSource } from "@/lib/explorer-planning/route-types";
import type { RunWorkspace } from "@/lib/explorer-quest-runs/types";
import type { PlanLocation } from "./run-draft";
import type { QuestTerrainArtwork } from "../quest-terrain";

export type MapScene = {
  kind: "quest";
  map: QuestMap;
  regions?: QuestSpawnRegionLayer;
  features: QuestMapFeatureLocation[];
  portraits: Record<string, QuestPortrait>;
  artwork?: (QuestTerrainArtwork & { theme: string }) | null;
};

export type TowerScene = {
  kind: "tower";
  blockModifiers: TowerModifierView[];
  floors: { floorNumber: number; modifiers: TowerModifierView[] }[];
};

export type PlanScreenProps = {
  scene: MapScene | TowerScene;
  source: PlanSource;
  guides: PlanGuide[];
  workspace: RunWorkspace;
  scopeKey: string;
  location: PlanLocation;
};
