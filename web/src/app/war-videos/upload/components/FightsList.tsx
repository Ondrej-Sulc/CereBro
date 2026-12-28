import { FightBlock, type FightData } from "@/components/FightBlock";
import { Swords, Plus } from "lucide-react";
import type { ChampionChoice } from "@/types/champion";
import type { WarNode as PrismaWarNode } from "@prisma/client";
import styles from "../upload.module.css";

interface FightsListProps {
  excluded: string[];
  onToggle?: (id: string) => void;
  selectAllFights: (include: boolean) => void;
  fights: FightData[];
  onFightChange: (fight: FightData) => void;
  onRemoveFight: (id: string) => void;
  onAddFight: () => void;
  initialChampions: ChampionChoice[];
  initialNodes: PrismaWarNode[];
  prefightChampions: ChampionChoice[];
  uploadMode: "single" | "multiple";
  sourceMode: "upload" | "link";
  savedRecordingIds: string[];
  errors: Record<string, string>;
}

export function FightsList({ fights, excluded, onToggle, selectAllFights, onAddFight, onRemoveFight, ...props }: FightsListProps) {
  const multipleGroups = new Set(fights.map(fight => fight.battlegroup)).size > 1;
  return (
    <section className={styles.fights}>
      <div className={styles.fightHeading}>
        <h2><Swords size={20} />{onToggle ? "Select fights" : "Fights"} <span aria-live="polite">{onToggle ? `${fights.length - excluded.length} of ${fights.length}` : fights.length}</span></h2>
        {onToggle && fights.length > 1 && <button type="button" disabled={!!props.savedRecordingIds.length}
          onClick={() => selectAllFights(excluded.length > 0)}>
          {excluded.length ? "Select all" : "Clear all"}
        </button>}
      </div>
      {fights.map((fight, index) => (
        <FightBlock
          {...props}
          key={fight.id}
          index={index}
          fight={fight}
          included={!excluded.includes(fight.id)}
          multipleGroups={multipleGroups}
          onToggle={onToggle}
          onRemove={onRemoveFight}
          canRemove={!onToggle && fights.length > 1 && props.savedRecordingIds.length === 0}
        />
      ))}
      {!onToggle && <button type="button" className={styles.add} onClick={onAddFight} disabled={props.savedRecordingIds.length > 0}>
        <Plus size={18} />Add another fight
      </button>}
    </section>
  );
}
