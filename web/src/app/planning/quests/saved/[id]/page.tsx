import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { revokeExplorerRunShare } from "@/app/actions/explorer-quest-runs";
import { savedRunHref } from "@/lib/quest-plan-links";
import { ArrowLeft, ArrowRight, LockKeyhole } from "lucide-react";
import { getMyExplorerRunSnapshot } from "@/lib/explorer-quest-runs/server";
import type { RunPick, RunProgress } from "@/lib/explorer-quest-runs/types";

export const metadata: Metadata = {
    title: "Saved plan details - CereBro",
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
    const run = await getMyExplorerRunSnapshot(id);
    if (!run) notFound();

    const names = new Map(run.champions.map(champion => [champion.id, champion.name]));
    const champion = (pick: RunPick | null) => {
        if (!pick) return "None";
        const name = names.get(pick.championId) ?? `Champion #${pick.championId}`;
        return pick.stars === null ? name : `${name} · ${pick.stars}★`;
    };
    const assignments = Object.entries(run.selections);

    return (
        <div className="mx-auto max-w-4xl space-y-5 px-4 pb-14 pt-5 sm:px-6 sm:pt-8">
            <Link href="/planning/quests" className="inline-flex min-h-10 items-center gap-2 rounded-md text-sm font-medium text-cyan-200 hover:text-white focus-visible:outline-2 focus-visible:outline-cyan-300">
                <ArrowLeft aria-hidden="true" className="size-4" /> My Plans
            </Link>
            <header>
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-cyan-200">
                    <LockKeyhole className="size-4" aria-hidden="true" /> Private saved details
                </p>
                <h1 className="mt-2 break-words text-3xl font-semibold tracking-tight text-white">{run.title}</h1>
                <p className={hint}>
                    Last saved <time dateTime={run.updatedAt}>{date.format(new Date(run.updatedAt))}</time>
                    {" · "}Revision {run.revision} · Read only
                </p>
            </header>
            {run.shareEnabled ? (
                <section aria-labelledby="sharing" className={panel}>
                    <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="max-w-lg">
                            <h2 id="sharing" className={heading}>Sharing enabled</h2>
                            <p className={hint}>Stop sharing to permanently disable existing links, even if the map returns.</p>
                            {query?.sharing === "changed" && (
                                <p role="alert" className="mt-2 text-sm text-amber-200">
                                    Sharing is still on. Review the latest saved details and try again.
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
            <section className={panel}>
                <h2 className={heading}>Route choices</h2>
                <p className={hint}>These are the junctions and destinations saved with your run, even if the map has changed.</p>
                {Object.keys(run.choices).length ? routeChoices(run.choices) : <p className={hint}>No active route choices saved.</p>}
                {Object.keys(run.inactiveChoices).length > 0 && (
                    <>
                        <h3 className="mt-5 text-sm font-medium text-slate-300">Other saved branches</h3>
                        {routeChoices(run.inactiveChoices)}
                    </>
                )}
            </section>
            <section className={panel}>
                <h2 className={heading}>Fight assignments</h2>
                {assignments.length ? (
                    <>
                        <p className={hint}>All saved encounter locations, including picks on other branches.</p>
                        <ul className="mt-4 divide-y divide-slate-800">
                            {assignments.map(([location, choice]) => (
                                <li key={location} className="py-4 first:pt-0 last:pb-0">
                                    <h3 className="break-all font-mono text-sm text-cyan-200">{location}</h3>
                                    <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-[1fr_1fr_auto] sm:gap-5">
                                        {[
                                            ["Counter", champion(choice.counter)],
                                            ["Pre-fight", champion(choice.prefight)],
                                            ["Revives", String(choice.revivesUsed)],
                                        ].map(([label, value]) => (
                                            <div key={label} className="grid min-w-0 grid-cols-[5.5rem_1fr] items-baseline gap-1 sm:block">
                                                <dt className="text-xs text-slate-400">{label}</dt>
                                                <dd className="break-words text-slate-100 sm:mt-1">{value}</dd>
                                            </div>
                                        ))}
                                    </dl>
                                </li>
                            ))}
                        </ul>
                    </>
                ) : <p className={hint}>No fight assignments saved.</p>}
            </section>
            <section className={panel}>
                <h2 className={heading}>Synergy champions</h2>
                {run.synergyChampionIds.length ? (
                    <ul className="mt-3 flex flex-wrap gap-2 text-sm text-slate-100">
                        {run.synergyChampionIds.map(championId => (
                            <li key={championId} className="min-w-0 break-words rounded-xl border border-slate-700 px-3 py-2">
                                {champion({ championId, stars: run.synergyStars?.[championId] ?? null })}
                            </li>
                        ))}
                    </ul>
                ) : <p className={hint}>No synergy champions saved.</p>}
            </section>
        </div>
    );
}
