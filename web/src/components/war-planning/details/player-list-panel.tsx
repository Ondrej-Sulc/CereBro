import styles from "./players.module.css";
import { PlayerWithRoster, FightWithNode } from "@cerebro/core/data/war-planning/types";
import { War } from "@prisma/client";
import { ExtraChampion } from "../hooks/use-war-planning";
import type { WarPlannerChampion } from "@/types/champion";
import { PlayerListContent } from "./player-list-content";

interface PlayerListPanelProps {
  isOpen: boolean;
  onToggle: () => void;
  players: PlayerWithRoster[];
  currentFights: FightWithNode[];
  highlightedPlayerId: string | null;
  onHighlightPlayer: (playerId: string | null) => void;
  onSelectPlayer: (playerId: string | null) => void;
  isDesktop: boolean;
  currentBattlegroup: number;
  extraChampions: ExtraChampion[];
  onAddExtra: (playerId: string, championId: number) => void;
  onRemoveExtra: (extraId: string) => void;
  champions: WarPlannerChampion[];
  war: War;
  isReadOnly?: boolean;
  activeDefensePlan?: { placements: { defenderId: number | null; playerId: string | null }[] } | null;
}

export const PlayerListPanel = ({
  isOpen,
  onToggle,
  players,
  currentFights,
  highlightedPlayerId,
  onHighlightPlayer,
  onSelectPlayer,
  isDesktop,
  currentBattlegroup,
  extraChampions,
  onAddExtra,
  onRemoveExtra,
  champions,
  war,
  isReadOnly = false,
  activeDefensePlan,
}: PlayerListPanelProps) => {

  if (!isDesktop) return null;

  return (
    <aside className={styles.rail} data-open={isOpen} inert={!isOpen}>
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
        onClose={onToggle}
        war={war}
        isReadOnly={isReadOnly}
        activeDefensePlan={activeDefensePlan}
      />
    </aside>
  );
};

