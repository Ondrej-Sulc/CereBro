import Link from "next/link";
import { BookOpen, ChevronRight } from "lucide-react";
import { hierarchyLabel, type QuestSummary } from "@cerebro/core/domain/game-quests";
import { questDifficulty } from "@cerebro/core/domain/game-quests/browse";
import { displayName } from "@/lib/explorer-planning/route-title";
import type { QuestPortrait } from "@/lib/game-quests/presentation";
import { questCardBosses } from "./quest-card-bosses";
import { QuestBossPortraits } from "./quest-boss-portraits";
import styles from "./quest-boss-card.module.css";

type Props = {
  guideHref?: string;
  quest: QuestSummary;
  portraits: Record<string, QuestPortrait>;
};

export function QuestBossCard({ quest, portraits, guideHref }: Props) {
  const bosses = questCardBosses(quest, portraits);
  const number = hierarchyLabel(quest);
  const title = displayName(quest.name);
  const variant = [questDifficulty(quest), quest.coverage !== "full-map" && "Map unavailable"]
    .filter(Boolean).join(" · ");
  const sameRarity = bosses.every(boss => boss.rarity === bosses[0].rarity);

  return (
    <article className={styles.card}>
      <Link prefetch={false} href={`/quests/${encodeURIComponent(quest.id)}`}
        aria-label={`Quest ${number}: ${title}`} className={styles.link}>
        <QuestBossPortraits bosses={bosses} />
        <div className={styles.copy}>
          <h3><span className={styles.number}>{number}</span>{" "}{title}</h3>
          {variant && <p className={styles.variant}>{variant}</p>}
          {bosses.length ? (
            <ul className={styles.bosses} aria-label={bosses.length > 1 ? "Bosses" : "Boss"} role="list">
              {bosses.map((boss, i) => (
                <li key={`${boss.tierId}:${i}`}>
                  {i > 0 && <span aria-hidden="true"> · </span>}
                  {(!sameRarity || i === 0) && <span className={styles.rarity}>{boss.rarity}★&nbsp;</span>}
                  {displayName(boss.name)}
                </li>
              ))}
            </ul>
          ) : <p className={styles.bosses}>Boss information unavailable</p>}
        </div>
        {!guideHref && <ChevronRight className={styles.arrow} size={18} aria-hidden="true" />}
      </Link>
      {guideHref && (
        <Link prefetch={false} href={guideHref} className={styles.guide}
          aria-label={`Open fight guide for ${title}`}>
          <BookOpen size={16} aria-hidden="true" /> Guide
        </Link>
      )}
    </article>
  );
}
