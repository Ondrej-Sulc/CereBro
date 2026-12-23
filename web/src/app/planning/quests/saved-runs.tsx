import Image from "next/image";
import Link from "next/link";
import { Castle, ChevronRight, MapPinned, Target } from "lucide-react";
import type { RunPreview } from "@/lib/explorer-quest-runs/types";
import styles from "./saved-runs.module.css";

export type RunGroup = {
    name: string;
    variant?: string;
    objective?: string;
    art: string | null;
    tower: boolean;
    runs: {
        title: string;
        updated: Date;
        href: string | null;
        savedHref: string;
        preview?: RunPreview;
    }[];
};

const date = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const visiblePicks = 5;

function SavedPicks({ id, preview }: { id: string; preview: RunPreview }) {
    const { picks, otherPicks, progress } = preview;
    const description = [
        picks.length && `${progress ? "Current path" : "Saved picks"} · ${picks.map(pick => pick.name).join(", ")}`,
        otherPicks.length && `Other paths · ${otherPicks.map(pick => pick.name).join(", ")}`,
    ].filter(Boolean).join(". ");
    return <span id={id} className={styles.picks} data-run-picks role="img" aria-label={description} title={description}>
        {picks.slice(0, visiblePicks).map(pick => (
            <span key={pick.id} className={styles.portrait} data-run-pick>
                {pick.imageUrl ? <Image src={pick.imageUrl} alt="" width={28} height={28} unoptimized/> :
                    pick.name.split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase()}
            </span>
        ))}
        {picks.length > visiblePicks && <span>+{picks.length - visiblePicks}</span>}
        {otherPicks.length > 0 && <span className={styles.other}>{otherPicks.length} on other paths</span>}
    </span>;
}

export function SavedRunsHeader({ profileName }: { profileName: string }) {
    return <header className={styles.header}>
        <h1>My Plans</h1>
        <Link href="/quests" prefetch={false} className={styles.choose}>
            <MapPinned size={16} aria-hidden="true"/>Choose a quest
        </Link>
        <Link href="/profile" prefetch={false} className={styles.profile}>
            <span>{profileName}</span> <small>Active profile</small>
            <ChevronRight size={14} aria-hidden="true"/>
        </Link>
    </header>;
}

export function SavedRuns({ groups }: { groups: RunGroup[] }) {
    return <ul className={styles.list}>
        {groups.map((group, index) => {
            const headingId = `run-group-${index}`;
            return <li key={group.runs[0].savedHref} data-run-group className={styles.panel}>
                <div id={headingId} className={styles.source}>
                    {group.art && <Image className={styles.poster} src={group.art} alt="" fill sizes="160px"/>}
                    <h3>{group.tower && <Castle size={16} aria-hidden="true"/>}{group.name}</h3>
                    {group.variant && <p data-run-variant className={styles.variant}>{group.variant}</p>}
                    {group.objective && <p data-run-objective className={styles.objective}>
                        <Target size={14} aria-hidden="true"/>{group.objective}
                    </p>}
                </div>
                <ul aria-labelledby={headingId}>
                    {group.runs.map((run, runIndex) => {
                        const { preview } = run;
                        const progress = preview?.progress && preview.progress.total > 0 ? preview.progress : undefined;
                        const action = progress && progress.picked < progress.total ? "Continue" : "Open";
                        const progressId = progress ? `${headingId}-progress-${runIndex}` : undefined;
                        const picksId = preview?.picks.length || preview?.otherPicks.length ? `${headingId}-picks-${runIndex}` : undefined;
                        const label = <span className={styles.label}>
                            <span data-run-title>{run.title}</span>
                            <time dateTime={run.updated.toISOString()}>{date.format(run.updated)}</time>
                        </span>;
                        return <li data-run-row className={styles.row} key={run.savedHref}>
                            {run.href ?
                                <Link prefetch={false} href={run.href} className={styles.open}
                                    aria-label={`${action} run · ${run.title}`}
                                    aria-describedby={[headingId, progressId, picksId].filter(Boolean).join(" ")}>
                                    <span className={styles.heading}>
                                        {label}<span className={styles.openAction}>{action} <ChevronRight size={15} aria-hidden="true"/></span>
                                    </span>
                                    {progress && <span className={styles.progress}>
                                        <span aria-hidden="true">{progress.picked === progress.total
                                            ? `All ${progress.total} picked` : `${progress.picked} / ${progress.total} picked`}</span>
                                        <span id={progressId} className="sr-only">
                                            Counters picked for {progress.picked} of {progress.total} {progress.total === 1 ? "fight" : "fights"} on the current path
                                        </span>
                                        <span className={styles.track} aria-hidden="true">
                                            <span style={{ width: `${100 * progress.picked / progress.total}%` }}/>
                                        </span>
                                    </span>}
                                    {preview && picksId && <SavedPicks id={picksId} preview={preview}/>}
                                </Link> :
                                <div className={styles.unavailable}>{label}</div>}
                            <Link prefetch={false} href={run.savedHref} className={styles.summary}
                                aria-label={`Summary for ${run.title}`} aria-describedby={headingId}>
                                Summary
                            </Link>
                        </li>;
                    })}
                </ul>
            </li>;
        })}
    </ul>;
}
