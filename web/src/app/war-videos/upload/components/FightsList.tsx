import { FightBlock, type FightData } from "@/components/FightBlock";
import { Swords, Plus } from "lucide-react";
import type { Champion } from "@/types/champion";
import type { WarNode as PrismaWarNode } from "@prisma/client";
import styles from "../upload.module.css";

interface FightsListProps {
  excluded: string[];
  onToggle?: (id: string) => void;
  fights: FightData[];
  onFightChange: (fight: FightData) => void;
  onRemoveFight: (id: string) => void;
  onAddFight: () => void;
  initialChampions: Champion[];
  initialNodes: PrismaWarNode[];
  prefightChampions: Champion[];
  uploadMode: "single" | "multiple";
  sourceMode: "upload" | "link";
  savedRecordingIds: string[];
  errors: Record<string, string>;
}

export function FightsList({ fights, excluded, onToggle, onAddFight, onRemoveFight, ...props }: FightsListProps) {
  return (
    <section className={styles.fights}>
      <h2><Swords size={20} />Fights <span>{onToggle ? `${fights.length - excluded.length} of ${fights.length}` : fights.length}</span></h2>
      <p className={styles.hint}>{onToggle
        ? "Select only the fights in your videos."
        : "Check the matchup, deaths and prefights for each fight."}</p>
      {fights.map((fight, index) => (
        <FightBlock
          {...props}
          key={fight.id}
          index={index}
          fight={fight}
          included={!excluded.includes(fight.id)}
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
