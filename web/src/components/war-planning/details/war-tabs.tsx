import { memo } from "react";
import { Loader2 } from "lucide-react";
import WarMap, { type MapActions } from "../war-map";
import type { WarPlacement } from "@cerebro/core/data/war-planning/types";
import type { War, WarTactic, WarMapType } from "@prisma/client";

interface WarTabsProps {
  renderToolbar?: (actions: MapActions) => React.ReactNode;
  activeTab: string;
  isFullscreen: boolean;
  loadingFights: boolean;
  currentFights: WarPlacement[];
  warId?: string; // Optional for Defense
  war?: War; // Optional for Defense
  mapType: WarMapType; // Required
  historyContext?: {
      warTier?: number | null;
      allianceId?: string | null;
      mapType?: WarMapType | null;
  };
  selectedNodeId: number | null;
  historyFilters: {
      onlyCurrentTier: boolean;
      onlyAlliance: boolean;
      minSeason: number | undefined;
  };
  activeTactic: WarTactic | null;
  activeTag?: { name: string } | null;
  onNodeClick: (nodeId: number, fight?: WarPlacement) => void;
  onToggleFullscreen: () => void;
  highlightedPlayerId: string | null;
  onTogglePlayerPanel?: () => void;
  isPlayerPanelOpen?: boolean;
  bgColors?: Record<number, string>;
}

export const WarTabs = memo(function WarTabs({
  activeTab, loadingFights, currentFights, bgColors, war, ...map
}: WarTabsProps) {
  const bg = Number(activeTab.slice(2));
  const pending = loadingFights && currentFights.length === 0;
  // Battlegroups share a layout. Replacing the stage here would reset pan and zoom,
  // including when a previously empty group gets its first assignments.
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden" aria-label={`BG ${bg} war map`} role="region" aria-busy={pending}>
      <WarMap {...map} battlegroup={bg} currentWar={war} fights={currentFights} loadingFights={loadingFights} accentColor={bgColors?.[bg]} />
      {pending && (
        <div role="status" className="pointer-events-none absolute inset-x-0 top-1/2 z-10 mx-auto flex w-fit -translate-y-1/2 items-center gap-2 rounded-full border border-sky-300/25 bg-slate-950/95 px-4 py-2 text-sm text-sky-100 shadow-lg">
          <Loader2 className="h-4 w-4 motion-safe:animate-spin" /> Loading BG {bg}
        </div>
      )}
    </div>
  );
});
