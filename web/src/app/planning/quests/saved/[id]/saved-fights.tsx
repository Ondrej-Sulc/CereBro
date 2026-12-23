import Image from "next/image";
import { ArrowRight, HeartPulse, UserRound } from "lucide-react";
import type { RunPick, RunSelection, RunSnapshot } from "@/lib/explorer-quest-runs/types";
import styles from "./saved.module.css";

type Fighter = { name: string; imageUrl?: string | null };
type Fight = NonNullable<RunSnapshot["route"]>["fights"][number];
type Assignment = { id: string; choice: RunSelection; fight?: Fight };

function Champion({ fighter, stars }: { fighter?: Fighter; stars: number | null }) {
    const name = fighter?.name ?? "Unknown champion";
    return <span className={styles.champion}>
        <span className={styles.portrait} aria-hidden="true">
            {fighter?.imageUrl ? <Image src={fighter.imageUrl} alt="" width={36} height={36} unoptimized/> :
                fighter ? name.split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase() : <UserRound size={16}/>}
        </span>
        <span>{name}{stars != null && <small>{stars}★</small>}</span>
    </span>;
}

export function SavedFights({ run, picked }: { run: RunSnapshot; picked: number }) {
    const { route } = run;
    const champions = new Map(run.champions.map(champion => [champion.id, champion]));
    const pick = ({ championId, stars }: RunPick) => <Champion fighter={champions.get(championId)} stars={stars}/>;
    const active: Assignment[] = [];
    const other: Assignment[] = [];
    // Only the verified route determines fight order. Never guess based on stored keys.
    const pending = new Map(Object.entries(run.selections).filter(([, s]) => s.counter || s.prefight || s.revivesUsed > 0));
    for (const fight of route?.fights ?? []) {
        const choice = pending.get(fight.id);
        if (!choice) continue;
        pending.delete(fight.id);
        const list = fight.number == null ? other : active;
        list.push({ id: fight.id, choice, fight });
    }
    const unknown = Array.from(pending, ([id, choice]) => ({ id, choice }));

    function section(kind: "route" | "other" | "unknown", title: string, rows: Assignment[]) {
        const numbered = kind === "route";
        if (!rows.length && !(numbered && route)) return null;
        return <section data-fights={kind} aria-labelledby={kind}>
            <div className={styles.sectionTitle}>
                <h2 id={kind}>{title}</h2>
                {numbered && route && route.fightCount > 0 && <span>
                    {route.pathIndex != null && `Path ${route.pathIndex + 1} · `}
                    {picked} of {route.fightCount} {route.fightCount === 1 ? "fight" : "fights"} picked
                </span>}
            </div>
            {rows.length ? <div className={styles.fights}>
                <div className={styles.columns} aria-hidden="true">
                    <span>{numbered && "#"}</span><span>Defender</span><span/><span>Counter</span>
                </div>
                <ul>
                    {rows.map(({ id, fight, choice }) => (
                        <li key={id} className={styles.fight} data-saved-fight>
                            {fight?.number != null && <span className={styles.number} data-fight-number>
                                <span className="sr-only">Fight </span>{fight.number}
                            </span>}
                            <div className={styles.defender}>
                                {fight ? <><span className="sr-only">Defender </span><Champion fighter={fight} stars={fight.rarity}/></> :
                                    <span className={styles.muted}>Defender unavailable</span>}
                            </div>
                            {choice.counter && <>
                                <ArrowRight size={14} className={styles.arrow} aria-hidden="true"/>
                                <div data-counter><span className="sr-only">Counter </span>{pick(choice.counter)}</div>
                            </>}
                            {(choice.prefight || choice.revivesUsed > 0) && <div className={styles.extras}>
                                {choice.prefight && <span data-prefight>Pre-fight {pick(choice.prefight)}</span>}
                                {choice.revivesUsed > 0 && <span data-revives>
                                    <HeartPulse size={14} aria-hidden="true"/>{choice.revivesUsed} {choice.revivesUsed === 1 ? "revive" : "revives"}
                                </span>}
                            </div>}
                        </li>
                    ))}
                </ul>
            </div> : <p className={styles.muted}>No fight assignments saved for this route.</p>}
        </section>;
    }

    return <>
        {section("route", "Saved fights", active)}
        {section("other", "Other saved branches", other)}
        {section("unknown", "Saved assignments", unknown)}
        {!route && !unknown.length && <p className={styles.muted}>No fight assignments saved.</p>}
        {run.synergyChampionIds.length > 0 && <section data-synergies>
            <h2>Synergy champions</h2>
            <ul className={styles.synergies}>
                {run.synergyChampionIds.map(championId =>
                    <li key={championId}>{pick({ championId, stars: run.synergyStars?.[championId] ?? null })}</li>)}
            </ul>
        </section>}
    </>;
}
