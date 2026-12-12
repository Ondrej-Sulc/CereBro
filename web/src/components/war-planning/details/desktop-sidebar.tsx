import { cn } from "@/lib/utils";
import { RightPanelState, WarTacticWithTags } from "../hooks/use-war-planning";
import PlanningToolsPanel from "../planning-tools-panel";
import type { ActiveDefensePlan } from "@cerebro/core/data/war-planning/types";
import NodeEditor from "../node-editor";
import { PlayerWithRoster, FightWithNode, SeasonBanWithChampion, WarBanWithChampion } from "@cerebro/core/data/war-planning/types";
import { Champion } from "@/types/champion";
import { War, WarFight } from "@prisma/client";
import { HistoricalFightStat } from "@/app/planning/history-actions";
import { ExtraChampion } from "../hooks/use-war-planning";

interface DesktopSidebarProps {
  rightPanelState: RightPanelState;
  players: PlayerWithRoster[];
  champions: Champion[];
  war: War;
  warId: string;
  currentBattlegroup: number;
  selectedNodeId: number | null;
  selectedFight: FightWithNode | null;
  activeTactic: WarTacticWithTags | null;
  historyFilters: {
      onlyCurrentTier: boolean;
      onlyAlliance: boolean;
      minSeason: number | undefined;
  };
  onHistoryFiltersChange: React.Dispatch<React.SetStateAction<{
      onlyCurrentTier: boolean;
      onlyAlliance: boolean;
      minSeason: number | undefined;
  }>>;
  historyCache: React.MutableRefObject<Map<string, HistoricalFightStat[]>>;
  onClose: () => void;
  onNavigate: (direction: 'up' | 'down' | 'left' | 'right') => void;
  onSave: (updatedFight: Partial<WarFight> & { prefightChampionIds?: number[] }) => void;
  seasonBans: SeasonBanWithChampion[];
  warBans: WarBanWithChampion[];
  onAddExtra: (playerId: string, championId: number) => void;
  currentFights: FightWithNode[];
  extraChampions: ExtraChampion[];
  isReadOnly?: boolean;
  activeDefensePlan?: ActiveDefensePlan | null;
  error?: string | null;
}

export function DesktopSidebar({
  rightPanelState,
  players,
  champions,
  war,
  warId,
  currentBattlegroup,
  selectedNodeId,
  selectedFight,
  activeTactic,
  historyFilters,
  onHistoryFiltersChange,
  historyCache,
  onClose,
  onNavigate,
  onSave,
  seasonBans,
  warBans,
  onAddExtra,
  currentFights,
  extraChampions,
  isReadOnly = false,
  activeDefensePlan,
  error,
}: DesktopSidebarProps) {
  return (
    <div 
      className={cn(
        "hidden lg:block border-l border-slate-800 bg-slate-950 transition-all duration-300 ease-in-out overflow-hidden",
        rightPanelState !== 'closed' ? "w-[400px]" : "w-0"
      )}
    >
      <div className="w-[400px] h-full">
        {rightPanelState === 'tools' && (
          <PlanningToolsPanel 
            players={players} 
            champions={champions} 
            allianceId={war.allianceId} 
            currentBattlegroup={currentBattlegroup}
            onClose={onClose} 
            onAddExtra={onAddExtra}
            activeDefensePlan={activeDefensePlan}
            assignedChampions={currentFights
                .flatMap(f => f.player?.id && f.attackerId 
                    ? [{ playerId: f.player.id, championId: f.attackerId }] 
                    : []
                )
            }
            activeTag={activeTactic?.attackTag}
            isReadOnly={isReadOnly}
          />
        )}
        {rightPanelState === 'editor' && (
           <NodeEditor
              key={selectedFight?.id ?? `${warId}-${currentBattlegroup}-${selectedNodeId}`}
              onClose={onClose}
              warId={warId}
              battlegroup={selectedFight?.battlegroup ?? currentBattlegroup}
              nodeId={selectedNodeId}
              currentFight={selectedFight}
              onSave={onSave}
              champions={champions}
              players={players}
              onNavigate={onNavigate}
              currentWar={war}
              historyFilters={historyFilters}
              onHistoryFiltersChange={onHistoryFiltersChange}
              historyCache={historyCache}
              activeTactic={activeTactic}
              seasonBans={seasonBans}
              warBans={warBans}
              currentFights={currentFights}
              extraChampions={extraChampions}
              isReadOnly={isReadOnly}
              activeDefensePlan={activeDefensePlan}
              error={error}
          />
        )}
      </div>
    </div>
  );
}
