import Image from "next/image";
import Link from "next/link";
import { Castle, ChevronRight, MapPinned, Target } from "lucide-react";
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
    }[];
};

const date = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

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
                    {group.runs.map(run => {
                        const label = <span className={styles.label}>
                            <span data-run-title>{run.title}</span>
                            <time dateTime={run.updated.toISOString()}>{date.format(run.updated)}</time>
                        </span>;
                        return <li data-run-row className={styles.row} key={run.savedHref}>
                            {run.href ?
                                <Link prefetch={false} href={run.href} className={styles.open}
                                    aria-label={`Open run · ${run.title}`} aria-describedby={headingId}>
                                    {label}<span className={styles.openAction}>Open <ChevronRight size={15} aria-hidden="true"/></span>
                                </Link> :
                                <div className={styles.unavailable}>{label}</div>}
                            <Link prefetch={false} href={run.savedHref} className={styles.details}
                                aria-label={`Details for ${run.title}`} aria-describedby={headingId}>
                                Details
                            </Link>
                        </li>;
                    })}
                </ul>
            </li>;
        })}
    </ul>;
}
