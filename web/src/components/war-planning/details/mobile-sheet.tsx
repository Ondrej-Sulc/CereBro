import { useEffect, useState, useRef, useCallback } from "react";
import { motion, AnimatePresence, useAnimation, useMotionValue } from "framer-motion";
import NodeEditor from "../node-editor";
import { PlayerWithRoster, FightWithNode, SeasonBanWithChampion, WarBanWithChampion } from "@cerebro/core/data/war-planning/types";
import { Champion } from "@/types/champion";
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
  isDesktop: boolean;
  rightPanelState: RightPanelState;
  selectedNodeId: number | null;
  selectedFight: FightWithNode | null;
  warId: string;
  war: War;
  champions: Champion[];
  players: PlayerWithRoster[];
  activeTactic: WarTactic | null;
  historyFilters: HistoryFilters;
  onHistoryFiltersChange: React.Dispatch<React.SetStateAction<HistoryFilters>>; 
  historyCache: React.MutableRefObject<Map<string, HistoricalFightStat[]>>;
  onClose: () => void;
  onNavigate: (direction: 'up' | 'down' | 'left' | 'right') => void;
  onSave: (updatedFight: Partial<WarFight> & { prefightChampionIds?: number[] }) => void;
  seasonBans: SeasonBanWithChampion[];
  warBans: WarBanWithChampion[];
  // Roster props
  currentFights: FightWithNode[];
  highlightedPlayerId: string | null;
  onHighlightPlayer: (id: string | null) => void;
  selectedPlayerId: string | null;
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
  isDesktop,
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
  const controls = useAnimation();
  const sheetRef = useRef<HTMLDivElement>(null);
  const sheetHeight = useMotionValue(0); // Tracks current height

  // Refs for drag state
  const isDragging = useRef(false);
  const startY = useRef(0);
  const startHeight = useRef(0);

  // Snap points for height (in pixels)
  // These need to be responsive to actual screen height.
  const [minDragHeight, setMinDragHeight] = useState(0);
  const [collapsedHeight, setCollapsedHeight] = useState(0);
  const [expandedHeight, setExpandedHeight] = useState(0);
  
  // Recalculate heights on mount and resize
  useEffect(() => {
    const calculateHeights = () => {
      if (typeof window !== 'undefined') {
        const totalHeight = window.innerHeight;
        // Handle height around 40px for handle
        setMinDragHeight(40); 
        setCollapsedHeight(Math.max(40, totalHeight * 0.4)); // 40% of viewport height
        setExpandedHeight(Math.max(40, totalHeight * 0.85)); // 85% of viewport height
      }
    };

    calculateHeights();
    window.addEventListener('resize', calculateHeights);
    return () => window.removeEventListener('resize', calculateHeights);
  }, []);

  const isOpen = rightPanelState === 'editor' || rightPanelState === 'roster';

  useEffect(() => {
      if (isOpen) {
          // If opening, start at collapsed height. If already open, maintain current height.
          const target = sheetHeight.get() > 0 ? sheetHeight.get() : collapsedHeight;
          if (target > 0) {
              controls.start({ height: target });
          }
      } else {
          controls.start({ height: 0 }); // When closed, fully collapse
          sheetHeight.set(0);
      }
  }, [isOpen, controls, collapsedHeight, sheetHeight]);

  // Pointer Event Handlers for Resizing
  const handlePointerMove = useCallback((e: PointerEvent) => {
      if (!isDragging.current) return;

      const deltaY = startY.current - e.clientY; // Dragging UP (negative clientY delta) increases height
      let newHeight = startHeight.current + deltaY;

      // Clamp height between min_drag_height (handle only) and expanded height
      newHeight = Math.max(minDragHeight, Math.min(newHeight, expandedHeight));
      sheetHeight.set(newHeight);
  }, [minDragHeight, expandedHeight, sheetHeight]);

  const handlePointerUpRef = useRef<() => void>(() => {});

  const handlePointerUp = useCallback(() => {
      if (!isDragging.current) return;
      isDragging.current = false;

      // Clean up listeners
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUpRef.current);

      const currentHeight = sheetHeight.get();
      
      // If dragged very low (near handle), close
      if (currentHeight < minDragHeight + 20) {
          onClose();
          controls.start({ height: 0 });
          sheetHeight.set(0);
          return;
      }
      // When released, animate to the current height (no snapping).
      controls.start({ height: currentHeight });
  }, [sheetHeight, minDragHeight, controls, onClose, handlePointerMove]);

  // Keep ref synced
  useEffect(() => {
    handlePointerUpRef.current = handlePointerUp;
  }, [handlePointerUp]);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
      e.preventDefault(); // Prevent text selection
      isDragging.current = true;
      startY.current = e.clientY;
      startHeight.current = sheetHeight.get();

      // Attach window listeners to track drag outside the handle
      window.addEventListener('pointermove', handlePointerMove, { passive: false });
      window.addEventListener('pointerup', handlePointerUp);
  }, [sheetHeight, handlePointerMove, handlePointerUp]);

  // Cleanup on unmount
  useEffect(() => {
      return () => {
          window.removeEventListener('pointermove', handlePointerMove);
          // Use the ref for cleanup as well to be safe, though handlePointerUp is stable enough in dependency
          window.removeEventListener('pointerup', handlePointerUpRef.current);
      };
  }, [handlePointerMove]);


  if (isDesktop) return null; // Hide mobile sheet on desktop

  return (
    <AnimatePresence>
      {/* We only render the sheet if it's in open state, otherwise its height is 0 */}
      {isOpen && (
        <motion.div
            key="mobile-sheet"
            ref={sheetRef}
            initial={{ height: 0 }}
            animate={controls}
            exit={{ height: 0 }}
            transition={{ type: "spring", damping: 25, stiffness: 300 }}
            className="w-full bg-slate-950 border-t border-slate-800 shadow-2xl flex flex-col shrink-0"
            style={{ height: sheetHeight, willChange: "height" }} // Use motion value for height
        >
            {/* Drag Handle */}
            <div 
                onPointerDown={handlePointerDown}
                className="w-full h-6 flex items-center justify-center cursor-grab active:cursor-grabbing bg-slate-900 hover:bg-slate-800 transition-colors shrink-0 touch-none"
            >
                <div className="w-12 h-1.5 bg-slate-600 rounded-full" />
            </div>

            {/* Content */}
            <div className="flex-1 overflow-hidden relative bg-slate-950">
               {rightPanelState === 'editor' ? (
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
            </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
