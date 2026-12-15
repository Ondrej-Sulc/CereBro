import { attemptLabel, creditLabel, type AttemptInfo } from "@cerebro/core/domain/war-attempts";
import type { CSSProperties } from "react";
import { Shield, Skull, Swords, Trophy, Zap } from "lucide-react";
import { FightMatchup } from "@/components/war-planning/my-war/briefing";
import { Portrait } from "@/components/war-planning/my-war/summary";
import { getChampionClassColors } from "@/lib/championClassHelper";
import type { BriefingChampion } from "@/lib/war-briefing";
import styles from "./videos.module.css";

type Fighter = (BriefingChampion & { tags: { name: string }[] }) | null;
type Tactic = {
  attackTag: { name: string } | null;
  defenseTag: { name: string } | null;
};

export function Outcome({ deaths, attempt }: { deaths: number; attempt?: AttemptInfo }) {
  if (attempt && (attempt.attemptCount ?? 1) > 1) return (
    <span className="flex flex-col gap-1 text-xs font-semibold text-sky-200">
      <span>{attemptLabel(attempt)} · {creditLabel(attempt)}</span>
      {deaths > 0 && <span className={styles.deaths}><Skull size={14}/>{deaths} {deaths === 1 ? "death" : "deaths"}</span>}
    </span>
  );
  return deaths > 0
    ? <span className={styles.deaths}><Skull size={15} />{deaths} {deaths === 1 ? "death" : "deaths"}</span>
    : <span className={styles.solo}><Trophy size={15} />Solo</span>;
}

function FighterPortrait({ champion, attacking }: { champion: Fighter; attacking?: boolean }) {
  const color = champion ? getChampionClassColors(champion.class).color : "#9bb5d6";
  return (
    <div style={{ "--class": color } as CSSProperties}>
      <span>{attacking ? "Attacker" : "Defender"}</span>
      <Portrait champion={champion} size={80} />
      <strong>{champion?.name ?? "Unknown"}</strong>
    </div>
  );
}

export function Matchup({ attacker, defender, prefights, tactic, featured = false }: {
  attacker: Fighter;
  defender: Fighter;
  prefights: BriefingChampion[];
  tactic?: Tactic | null;
  featured?: boolean;
}) {
  const attack = tactic?.attackTag?.name;
  const defense = tactic?.defenseTag?.name;
  const attackApplies = attack && attacker?.tags?.some(tag => tag.name === attack);
  const defenseApplies = defense && defender?.tags?.some(tag => tag.name === defense);

  return (
    <div className={featured ? styles.featured : styles.matchup}>
      {featured ? (
        <div className={styles.duel}>
          <FighterPortrait champion={attacker} attacking />
          <b>VS</b>
          <FighterPortrait champion={defender} />
        </div>
      ) : <FightMatchup attacker={attacker} defender={defender} />}
      {(attackApplies || defenseApplies || prefights.length > 0) && (
        <div className={styles.effects}>
          {attackApplies && <span className={styles.attack}><Swords size={15} />
            <span className="sr-only">Attacker tactic </span>{attack}</span>}
          {defenseApplies && <span className={styles.defense}><Shield size={15} />
            <span className="sr-only">Defender tactic </span>{defense}</span>}
          {prefights.map(champion => (
            <span key={champion.id} className={styles.prefight}>
              <Zap size={14} /><span className="sr-only">Prefight </span>
              <Portrait champion={champion} size={22} />{champion.name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
