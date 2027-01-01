import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import styles from "./mobile-sheet.module.css";
import NodeEditor from "../node-editor";
import { PlayerWithRoster, FightWithNode, SeasonBanWithChampion, WarBanWithChampion } from "@cerebro/core/data/war-planning/types";
import type { WarPlannerChampion } from "@/types/champion";
import { War, WarFight, WarTactic } from "@prisma/client";
import { HistoricalFightStat } from "@/app/planning/history-actions";
import { RightPanelState, ExtraChampion } from "../hooks/use-war-planning";
import { PlayerListContent } from "./player-list-content";

interface HistoryFilters {
  onlyCurrentTier: boolean;
  onlyAlliance: boolean;
  minSeason: number | undefined;
}

interface MobileSheetProps {
  rightPanelState: RightPanelState;
  selectedNodeId: number | null;
  selectedFight: FightWithNode | null;
  warId: string;
  war: War;
  champions: WarPlannerChampion[];
  players: PlayerWithRoster[];
  activeTactic: WarTactic | null;
  historyFilters: HistoryFilters;
  onHistoryFiltersChange: React.Dispatch<React.SetStateAction<HistoryFilters>>;
  historyCache: React.MutableRefObject<Map<string, HistoricalFightStat[]>>;
  onClose: () => void;
  onNavigate: (direction: 'up' | 'down' | 'left' | 'right') => void;
  onAttemptsSaved: () => void;
  onSave: (updatedFight: Partial<WarFight> & { prefightChampionIds?: number[] }) => void;
  seasonBans: SeasonBanWithChampion[];
  warBans: WarBanWithChampion[];
  // Roster props
  currentFights: FightWithNode[];
  highlightedPlayerId: string | null;
  onHighlightPlayer: (id: string | null) => void;
  onSelectPlayer: (id: string | null) => void;
  currentBattlegroup: number;
  extraChampions: ExtraChampion[];
  onAddExtra: (playerId: string, championId: number) => void;
  onRemoveExtra: (extraId: string) => void;
  isReadOnly?: boolean;
  activeDefensePlan?: { placements: { defenderId: number | null; playerId: string | null }[] } | null;
  error?: string | null;
}

export function MobileSheet({
  rightPanelState,
  selectedNodeId,
  selectedFight,
  warId,
  war,
  champions,
  players,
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
  currentFights,
  highlightedPlayerId,
  onHighlightPlayer,
  onSelectPlayer,
  currentBattlegroup,
  extraChampions,
  onAddExtra,
  onRemoveExtra,
  isReadOnly = false,
  activeDefensePlan,
  error,
}: MobileSheetProps) {
  if (rightPanelState !== "editor" && rightPanelState !== "roster") return null;

  return (
    <ResizableSheet onClose={onClose}>
      {rightPanelState === 'editor' ? (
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
      ) : (
        <PlayerListContent
          players={players}
          currentFights={currentFights}
          highlightedPlayerId={highlightedPlayerId}
          onHighlightPlayer={onHighlightPlayer}
          onSelectPlayer={onSelectPlayer}
          currentBattlegroup={currentBattlegroup}
          extraChampions={extraChampions}
          onAddExtra={onAddExtra}
          onRemoveExtra={onRemoveExtra}
          champions={champions}
          onClose={onClose}
          war={war}
          isReadOnly={isReadOnly}
          activeDefensePlan={activeDefensePlan}
        />
      )}
    </ResizableSheet>
  );
}

// Keep the height relative to the space below the BG switcher, including on rotation.
function ResizableSheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const [height, setHeight] = useState<number | null>(null);
  const drag = useRef<{ id: number; y: number; height: number; available: number; workspace: HTMLElement } | null>(null);
  const moved = useRef(false);
  const expanded = height !== null && height > 0.7;
  const Chevron = expanded ? ChevronDown : ChevronUp;

  const endDrag = useCallback(() => {
    drag.current?.workspace.style.removeProperty("--war-map-drag-height");
    drag.current = null;
  }, []);
  useEffect(() => endDrag, [endDrag]);

  function cancelDrag(event: React.PointerEvent) {
    if (drag.current?.id !== event.pointerId) return;
    endDrag();
    setHeight(null);
  }

  return (
    <div className={`${styles.sheet} flex min-h-0 shrink-0 flex-col overflow-hidden bg-slate-950 shadow-2xl`}
      style={{ "--sheet-height": height === null ? undefined : height * 100 + "%" } as CSSProperties}>
      <button type="button" aria-label={expanded ? "Collapse panel" : "Expand panel"}
        className={`${styles.handle} h-7 shrink-0 touch-none select-none items-center justify-center gap-1.5 bg-[#0f1d33] text-sky-200 hover:bg-[#172b48] focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-sky-300 cursor-grab active:cursor-grabbing`}
        onClick={event => {
          if (!event.detail || !moved.current) setHeight(expanded ? null : 1);
        }}
        onKeyDown={event => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          event.stopPropagation();
          setHeight(event.key === "ArrowUp" ? 1 : null);
        }}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0 || drag.current) return;
          const panel = event.currentTarget.parentElement;
          const workspace = panel?.parentElement;
          const available = workspace?.clientHeight;
          if (!panel || !workspace || !available) return;
          moved.current = false;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { id: event.pointerId, y: event.clientY, height: panel.offsetHeight, available, workspace };
        }}
        onPointerMove={event => {
          const start = drag.current;
          if (!start || start.id !== event.pointerId) return;
          const distance = start.y - event.clientY;
          if (!moved.current) {
            if (Math.abs(distance) < 5) return;
            // Cover the largest possible map once. Only the clip changes on subsequent moves.
            start.workspace.style.setProperty("--war-map-drag-height", start.available + "px");
            moved.current = true;
          }
          setHeight(Math.min(1, Math.max(32, start.height + distance) / start.available));
        }}
        onPointerUp={event => {
          const start = drag.current;
          if (!start || start.id !== event.pointerId) return;
          endDrag();
          if (moved.current && start.height + start.y - event.clientY < 60) onClose();
        }}
        onPointerCancel={cancelDrag}
        onLostPointerCapture={cancelDrag}
      >
        <span className="h-1 w-10 rounded-full bg-[#7093b4]" />
        <Chevron size={15} />
      </button>
      <div className="relative min-h-0 flex-1 overflow-hidden">{children}</div>
    </div>
  );
}
