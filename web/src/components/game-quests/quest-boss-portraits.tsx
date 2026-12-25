import Image from "next/image";
import { UserRound } from "lucide-react";
import styles from "./quest-collection.module.css";

type Portrait = { name: string; rarity: number; src: string | null; color?: string };

export function QuestBossPortraits({ bosses }: { bosses: Portrait[] }) {
  return (
    <span className={styles.faces} data-multiple={bosses.length > 1} aria-hidden="true">
      {bosses.map((boss, i) => (
        <span key={i} className={styles.face} style={{ borderColor: boss.color }}
          title={`${boss.name} · ${boss.rarity}-star boss`}>
          {boss.src ? <Image src={boss.src} alt="" width={48} height={48} /> : <UserRound size={20} />}
        </span>
      ))}
    </span>
  );
}
