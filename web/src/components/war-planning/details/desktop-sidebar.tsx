import { cn } from "@/lib/utils";
import { RightPanelState, WarTacticWithTags } from "../hooks/use-war-planning";
import PlanningToolsPanel from "../planning-tools-panel";
import type { ActiveDefensePlan } from "@cerebro/core/data/war-planning/types";
import NodeEditor from "../node-editor";
import { PlayerWithRoster, FightWithNode, SeasonBanWithChampion, WarBanWithChampion } from "@cerebro/core/data/war-planning/types";
import type { WarPlannerChampion } from "@/types/champion";
import { War, WarFight } from "@prisma/client";
import { HistoricalFightStat } from "@/app/planning/history-actions";
import { ExtraChampion } from "../hooks/use-war-planning";

interface DesktopSidebarProps {
  rightPanelState: RightPanelState;
  players: PlayerWithRoster[];
  champions: WarPlannerChampion[];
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
  onAttemptsSaved: () => void;
  onSave: (updatedFight: Partial<WarFight> & { prefightChampionIds?: number[] }) => void;
  seasonBans: SeasonBanWithChampion[];
  warBans: WarBanWithChampion[];
  onAddExtra: (playerId: string, championId: number) => void;
  currentFights: FightWithNode[];
  assignedChampions: { playerId: string; championId: number }[];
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
  onAttemptsSaved,
  seasonBans,
  warBans,
  onAddExtra,
  currentFights,
  assignedChampions,
  extraChampions,
  isReadOnly = false,
  activeDefensePlan,
  error,
}: DesktopSidebarProps) {
  return (
    <div 
      className={cn(
        "hidden shrink-0 overflow-hidden bg-slate-950 transition-[width] duration-200 ease-out motion-reduce:transition-none lg:block",
        rightPanelState !== 'closed' ? "w-[min(400px,36vw)] border-l border-[#273954]" : "w-0"
      )}
    >
      <div className="h-full w-[min(400px,36vw)]">
        {rightPanelState === 'tools' && (
          <PlanningToolsPanel key={currentBattlegroup}
            players={players} 
            champions={champions} 
            allianceId={war.allianceId} 
            currentBattlegroup={currentBattlegroup}
            onClose={onClose} 
            onAddExtra={onAddExtra}
            activeDefensePlan={activeDefensePlan}
            assignedChampions={assignedChampions}
            activeTag={activeTactic?.attackTag}
            isReadOnly={isReadOnly}
          />
        )}
        {rightPanelState === 'editor' && (
           <NodeEditor
              onClose={onClose}
              warId={warId}
              battlegroup={currentBattlegroup}
              nodeId={selectedNodeId}
              currentFight={selectedFight}
              onSave={onSave}
              onAttemptsSaved={onAttemptsSaved}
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
