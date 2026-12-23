import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { revokeExplorerRunShare } from "@/app/actions/explorer-quest-runs";
import { explorerPlanHref, savedRunHref } from "@/lib/quest-plan-links";
import { ArrowLeft, ArrowRight, ChevronDown, LockKeyhole } from "lucide-react";
import { getMyExplorerRunSnapshot } from "@/lib/explorer-quest-runs/server";
import type { RunPick, RunProgress } from "@/lib/explorer-quest-runs/types";
import { compactRunTitle } from "@/lib/explorer-quest-runs/title";
import { SavedFights } from "./saved-fights";
import styles from "./saved.module.css";

export const metadata: Metadata = {
    title: "Saved plan summary - CereBro",
    robots: { index: false, follow: false },
};

const date = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const panel = "rounded-2xl border border-slate-800 bg-slate-900/50 p-4 sm:p-6";
const heading = "text-lg font-semibold text-slate-100";
const hint = "mt-1 text-sm leading-6 text-slate-400";

function routeChoices(choices: RunProgress["choices"]) {
    return (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {Object.entries(choices).map(([from, to]) => (
                <li key={from} className="flex items-center gap-3 rounded-xl bg-slate-950/60 px-3 py-2.5 font-mono text-sm">
                    <span className="min-w-0 break-all text-slate-200">{from}</span>
                    <ArrowRight className="size-4 shrink-0 text-cyan-300" aria-hidden="true" />
                    <span className="sr-only">to</span>
                    <span className="min-w-0 break-all text-cyan-100">{to}</span>
                </li>
            ))}
        </ul>
    );
}

async function stopSharing(id: string, revision: number) {
    "use server";
    const result = await revokeExplorerRunShare({ id, revision });
    const path = savedRunHref(id);
    if (!result.ok) redirect(`${path}?sharing=changed`);
    revalidatePath("/planning/quests");
    revalidatePath(path);
    redirect(`${path}?sharing=off`);
}

export default async function SavedPlanPage({ params, searchParams }: {
    params: Promise<{ id: string }>;
    searchParams?: Promise<{ sharing?: string | string[] }>;
}) {
    const [{ id }, query] = await Promise.all([params, searchParams]);
    const run = await getMyExplorerRunSnapshot(id, true);
    if (!run) notFound();

    const { route } = run;
    const href = route && explorerPlanHref(run.ref, { run: run.id });
    const picked = route?.fights.filter(fight => fight.number != null && run.selections[fight.id]?.counter).length ?? 0;
    const title = route ? compactRunTitle(run.title, route.title, new Set()) : run.title;
    const names = new Map(run.champions.map(champion => [champion.id, champion.name]));
    const champion = (pick: RunPick) => {
        const name = names.get(pick.championId) ?? `Champion #${pick.championId}`;
        return pick.stars === null ? name : `${name} · ${pick.stars}★`;
    };

    return (
        <div className={styles.page}>
            <header>
                <div className={styles.navigation}>
                    <Link href="/planning/quests"><ArrowLeft size={16} aria-hidden="true"/>My Plans</Link>
                    {route && href && <Link className={styles.open} href={href} prefetch={false}>
                        {picked < route.fightCount ? "Continue" : "Open run"} <ArrowRight size={16} aria-hidden="true"/>
                    </Link>}
                </div>
                <h1>{title}</h1>
                {route && !title.includes(route.title) && <p className={styles.quest}>{route.title}</p>}
                <p className={styles.meta}>
                    <LockKeyhole size={13} aria-hidden="true"/>Read only · Last saved{" "}
                    <time dateTime={run.updatedAt}>{date.format(new Date(run.updatedAt))}</time>
                </p>
                {!route && <p className={styles.notice}>
                    Saved picks are shown without a verified route.
                </p>}
            </header>
            {run.shareEnabled ? (
                <section aria-labelledby="sharing" className={panel}>
                    <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="max-w-lg">
                            <h2 id="sharing" className={heading}>Sharing enabled</h2>
                            <p className={hint}>If you stop sharing, existing links to this run will stop working permanently.</p>
                            {query?.sharing === "changed" && (
                                <p role="alert" className="mt-2 text-sm text-amber-200">
                                    Sharing is still on. Review the latest summary and try again.
                                </p>
                            )}
                        </div>
                        <form action={stopSharing.bind(null, run.id, run.revision)}>
                            <button type="submit" className="min-h-11 rounded-xl border border-red-400/40 px-4 text-sm font-medium text-red-200 hover:bg-red-400/10 focus-visible:outline-2 focus-visible:outline-red-300">
                                Stop sharing
                            </button>
                        </form>
                    </div>
                </section>
            ) : query?.sharing === "off" ? (
                <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
                    Sharing is off. Existing links no longer open this run.
                </p>
            ) : null}
            <SavedFights run={run} picked={picked}/>
            <details className={styles.technical} data-technical>
                <summary>Technical details <ChevronDown size={16} aria-hidden="true"/></summary>
                <p className={hint}>Revision {run.revision}</p>
                {Object.keys(run.choices).length > 0 && <>
                    <h3>Route choices</h3>
                    {routeChoices(run.choices)}
                </>}
                {Object.keys(run.inactiveChoices).length > 0 && <>
                    <h3>Other saved branches</h3>
                    {routeChoices(run.inactiveChoices)}
                </>}
                {Object.keys(run.selections).length > 0 && <>
                    <h3>Fight assignments</h3>
                    <ul className="divide-y divide-slate-800">
                        {Object.entries(run.selections).map(([location, choice]) => (
                            <li key={location} className="py-3">
                                <code className="break-all text-cyan-200">{location}</code>
                                <dl className="mt-1 grid grid-cols-[6rem_1fr] gap-1">
                                    {choice.counter && <><dt>Counter</dt><dd>{champion(choice.counter)}</dd></>}
                                    {choice.prefight && <><dt>Pre-fight</dt><dd>{champion(choice.prefight)}</dd></>}
                                    {choice.revivesUsed > 0 && <><dt>Revives</dt><dd>{choice.revivesUsed}</dd></>}
                                </dl>
                            </li>
                        ))}
                    </ul>
                </>}
                {run.synergyChampionIds.length > 0 && <>
                    <h3>Synergy champions</h3>
                    <ul>{run.synergyChampionIds.map(championId => (
                        <li key={championId}>{champion({ championId, stars: run.synergyStars?.[championId] ?? null })}</li>
                    ))}</ul>
                </>}
            </details>
        </div>
    );
}
