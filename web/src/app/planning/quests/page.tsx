import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen, Castle, ChevronRight, Compass, MapPinned, Route, Target } from "lucide-react";
import { auth } from "@/auth";
import { getQuestCategories, getQuestPlans } from "@/app/actions/quest-catalog";
import QuestListClient from "@/components/planning/quest-list-client";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { getPresetTitle } from "@/lib/explorer-planning/guide-presets";
import { questSourceTitle, towerSourceTitle } from "@/lib/explorer-planning/route-title";
import { listMyArchivedExplorerRuns, listMyExplorerRuns } from "@/lib/explorer-quest-runs/server";
import { prisma } from "@/lib/prisma";
import { explorerPlanHref, hasExactLegacyScope, legacyScopeSelect, personalQuestHref, savedRunHref } from "@/lib/quest-plan-links";

export const metadata: Metadata = {
    title: "My Plans - CereBro",
    description: "Resume saved quest runs or choose another map in Quest Explorer.",
    robots: { index: false },
};

async function loadRuns() {
    const runs = await listMyExplorerRuns();
    if (!runs.length) return [];
    const objectiveIds = runs.flatMap(run => run.scopeKey.startsWith("objective:") ? [run.scopeKey.slice("objective:".length)] : []);
    // Only read catalog labels here. Opening a run loads and validates the full map.
    const [quests, towers, objectives] = await Promise.all([
        runs.some(r => r.ref.kind === "quest") ? import("@cerebro/core/data/game-quests") : null,
        runs.some(r => r.ref.kind === "tower") ? import("@/lib/game-towers").then(m => m.getTowerCatalog()) : [],
        objectiveIds.length ? prisma.questObjective.findMany({
            where: { id: { in: objectiveIds }, isVisible: true, questPlan: { status: "VISIBLE" } },
            select: { id: true, title: true },
        }) : [],
    ]);
    const titles = new Map(objectives.map(o => [`objective:${o.id}`, o.title]));
    return runs.map(run => {
        const { ref, scopeKey } = run;
        const objective = getPresetTitle(scopeKey) ?? titles.get(scopeKey);
        let source: string | null = null;
        if (scopeKey === "base" || objective) {
            if (ref.kind === "tower") {
                const tower = towers.find(t => t.id === ref.towerId);
                if (tower && (tower.capturedBlockNumbers ?? tower.blockNumbers).includes(ref.blockNumber)) {
                    source = towerSourceTitle(tower.name, ref.blockNumber);
                }
            } else {
                const quest = quests?.findQuest(ref.questId);
                if (quest?.coverage === "full-map") source = questSourceTitle(quest);
            }
        }
        // Keep private recovery available if a map or guide is no longer published.
        return {
            href: source ? explorerPlanHref(ref, { run: run.id }) : null,
            savedHref: savedRunHref(run.id),
            title: run.title, source, objective: source ? objective : null, tower: ref.kind === "tower",
            updated: new Date(run.updatedAt),
        };
    });
}

async function loadEarlierPlans(playerId: string) {
    const plans = await prisma.playerQuestPlan.findMany({
        where: {
            playerId, explorerRun: null, questPlan: { status: "VISIBLE" },
            OR: [{ questObjectiveId: null, scopeKey: "base" }, { questObjective: { isVisible: true } }],
            // Don't count empty placeholders created when featuring a player.
            AND: [{ OR: [
                { encounters: { some: {} } }, { synergyChampions: { some: {} } }, { routeChoices: { some: {} } },
            ] }],
        },
        select: {
            ...legacyScopeSelect,
            questPlan: { select: { title: true } },
        },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    });
    return plans.flatMap(plan => plan.playerId === playerId && hasExactLegacyScope(plan) ? [{
        href: personalQuestHref(plan.questPlanId, plan.questObjective?.slug),
        title: plan.questPlan.title,
        objective: plan.questObjective?.title,
    }] : []);
}

async function loadClassicGuides(playerId: string) {
    const [quests, categories, { guideHref }] = await Promise.all([
        getQuestPlans(undefined, "VISIBLE", playerId), getQuestCategories(), import("@/lib/explorer-planning/guide-href"),
    ]);
    const byId = new Map(categories.map(category => [category.id, category]));
    const included = new Set<string>();
    for (const quest of quests) {
        let id = quest.categoryId;
        while (id && !included.has(id)) {
            included.add(id);
            id = byId.get(id)?.parentId ?? null;
        }
    }
    return {
        quests: quests.map(quest => ({
            classicHref: personalQuestHref(quest.id),
            mapHref: guideHref(quest.id),
            title: quest.title, categoryId: quest.categoryId, teamLimit: quest.teamLimit,
            bannerUrl: quest.bannerUrl, bannerFit: quest.bannerFit, bannerPosition: quest.bannerPosition,
            hasVideo: !!quest.videoUrl, fightCount: quest.encounters?.length ?? 0,
            creator: quest.creator, creators: quest.creators, featuredPlayers: quest.featuredPlayers,
            playerCount: quest._count?.playerPlans ?? 0, personalProgress: quest.personalProgress,
            minStarLevel: quest.minStarLevel, maxStarLevel: quest.maxStarLevel, requiredClasses: quest.requiredClasses,
            requiredTags: quest.requiredTags?.map(({ id, name }) => ({ id, name })) ?? [],
        })),
        categories: categories.filter(category => included.has(category.id))
            .map(({ id, name, order, parentId, thumbnailUrl }) => ({ id, name, order, parentId, thumbnailUrl })),
    };
}

const day = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const action = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-cyan-300 px-4 text-sm font-semibold text-slate-950 transition hover:bg-cyan-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-300";
const inlineLink = "inline-flex min-h-10 items-center gap-2 rounded-md text-sm font-medium text-cyan-200 hover:text-white focus-visible:outline-2 focus-visible:outline-cyan-300";

export default async function QuestsPage({ searchParams }: {
    searchParams?: Promise<{ guides?: string | string[] }>;
}) {
    const session = await auth();
    const player = session?.user?.id ? await getUserPlayerWithAlliance() : null;
    const showGuides = (await searchParams)?.guides === "1";
    const [runs, archivedRuns, earlier, guides] = player ? await Promise.all([
        loadRuns(), listMyArchivedExplorerRuns(), loadEarlierPlans(player.id), showGuides ? loadClassicGuides(player.id) : null,
    ]) : [[], [], [], null];
    const active = new Set(runs.map(run => run.savedHref));
    const archived = archivedRuns.filter(run => !active.has(savedRunHref(run.id)));

    return (
        <div className="mx-auto max-w-6xl space-y-8 px-4 pb-14 pt-5 sm:px-6 sm:pt-8 lg:px-8">
            <header className="relative isolate overflow-hidden rounded-2xl border border-cyan-900/60 bg-[radial-gradient(ellipse_at_75%_0%,#153b49,transparent_64%),linear-gradient(115deg,#0b1926,#07111c)] p-5 sm:p-8">
                <Compass aria-hidden="true" className="pointer-events-none absolute -right-14 -top-20 -z-10 size-80 -rotate-12 text-cyan-200/[0.065]" strokeWidth={0.9} />
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-cyan-200">Quest Explorer</p>
                        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-white sm:text-4xl">My Plans</h1>
                        <p className="mt-2 max-w-lg text-sm leading-6 text-slate-300">
                            Choose a route on the map and save different teams for the same quest or challenge.
                        </p>
                        {player && (
                            <Link href="/profile" className={inlineLink}>
                                <span className="break-all">{player.ingameName}</span>
                                <span className="shrink-0 text-xs text-slate-400">Active profile</span>
                                <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
                            </Link>
                        )}
                    </div>
                    <Link href="/quests" className={`${action} shrink-0`}>
                        <MapPinned className="size-4" aria-hidden="true" /> Choose a quest <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                </div>
            </header>

            {!player ? (
                <section className="rounded-2xl border border-slate-800 bg-slate-900/50 px-5 py-8 text-center">
                    <h2 className="text-xl font-semibold text-white">{session?.user?.id ? "A player profile is required" : "Sign in to see your plans"}</h2>
                    <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-400">
                        {session?.user?.id ? "Link a player profile to save a team and return to it later." :
                            "You can explore maps as a guest. Sign in with Discord to save and reopen named runs."}
                    </p>
                    {!session?.user?.id && (
                        <form action="/api/auth/discord-login" method="get" className="mt-5">
                            <input type="hidden" name="redirectTo" value="/planning/quests" />
                            <button type="submit" className={action}>Sign in with Discord</button>
                        </form>
                    )}
                </section>
            ) : (
                <>
                    <section aria-labelledby="saved-runs">
                        <div className="mb-3 flex items-center justify-between gap-3">
                            <h2 id="saved-runs" className="text-lg font-semibold text-white">
                                Saved runs <span className="ml-1 text-sm font-medium text-slate-400">{runs.length}</span>
                            </h2>
                            {runs.length > 1 && <span className="text-xs text-slate-400">Recently updated first</span>}
                        </div>
                        {runs.length ? (
                            <ul className="grid gap-3 md:grid-cols-2">
                                {runs.map(run => {
                                    const Icon = run.tower ? Castle : run.objective ? Target : Route;
                                    return (
                                        <li key={run.savedHref} className="relative flex min-w-0 flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/50 p-4 transition hover:border-cyan-600/70 hover:bg-slate-900 sm:p-5">
                                            <div className="flex items-start gap-3 sm:gap-4">
                                                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-cyan-300/10 text-cyan-200">
                                                    <Icon aria-hidden="true" className="size-5" />
                                                </span>
                                                <div className="min-w-0 flex-1">
                                                    <h3 className="break-words font-semibold leading-snug text-white">{run.title}</h3>
                                                    <p className="mt-1 break-words text-sm text-slate-300">{run.source ?? "Map unavailable"}</p>
                                                    {run.objective && <p className="mt-1 break-words text-sm text-amber-200">{run.objective}</p>}
                                                    <time className="mt-2 block text-xs text-slate-400" dateTime={run.updated.toISOString()}>Updated {day.format(run.updated)}</time>
                                                </div>
                                            </div>
                                            <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 border-t border-slate-800 pt-1.5">
                                                <Link href={run.savedHref} prefetch={false}
                                                    className="relative z-10 inline-flex min-h-9 items-center rounded text-xs font-medium text-slate-300 underline-offset-4 hover:text-white hover:underline focus-visible:outline-2 focus-visible:outline-cyan-300">
                                                    View saved details <span className="sr-only">for {run.title}</span>
                                                </Link>
                                                {run.href && (
                                                    <Link href={run.href} prefetch={false}
                                                        className="group inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-cyan-200 after:absolute after:inset-0 after:rounded-2xl hover:text-cyan-100 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-cyan-300">
                                                        Open run <span className="sr-only">{run.title}</span>
                                                        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                                                    </Link>
                                                )}
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        ) : (
                            <div className="rounded-2xl border border-dashed border-slate-700 px-5 py-7 text-center">
                                <Route className="mx-auto mb-3 size-6 text-cyan-300" aria-hidden="true" />
                                <h3 className="font-semibold text-slate-100">{archived.length ? "No current Explorer runs" : "No saved Explorer runs yet"}</h3>
                                <p className="mt-1 text-sm leading-6 text-slate-400">Choose a map, plan your path, then name and save your run.</p>
                                <Link href="/quests" className={`${inlineLink} mt-2`}>Open Quest Explorer <ArrowRight className="size-4" aria-hidden="true" /></Link>
                            </div>
                        )}
                    </section>
                    {archived.length > 0 && (
                        <section aria-labelledby="archived-plans">
                            <h2 id="archived-plans" className="text-lg font-semibold text-white">Archived runs</h2>
                            <p className="mt-1 text-sm leading-6 text-slate-400">
                                These maps or challenges are unavailable. You can still review your saved choices and stop sharing.
                            </p>
                            <ul className="mt-3 divide-y divide-slate-800 rounded-2xl border border-slate-800">
                                {archived.map(run => (
                                    <li key={run.id}>
                                        <Link href={savedRunHref(run.id)} prefetch={false}
                                            className="group flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 hover:bg-slate-900 focus-visible:outline-2 focus-visible:outline-cyan-300">
                                            <span className="min-w-0 break-words text-sm font-medium text-slate-100">
                                                {run.title}
                                                <span className="mt-1 block text-xs font-normal text-slate-400">
                                                    Updated <time dateTime={run.updatedAt}>{day.format(new Date(run.updatedAt))}</time>
                                                    {run.shareEnabled && <span className="ml-2 text-amber-200">Sharing enabled</span>}
                                                </span>
                                            </span>
                                            <span className="inline-flex items-center gap-1 text-xs font-medium text-cyan-200 group-hover:text-white">
                                                View saved details <ChevronRight className="size-4" aria-hidden="true" />
                                            </span>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                    {earlier.length > 0 && (
                        <section aria-labelledby="earlier-plans">
                            <h2 id="earlier-plans" className="text-lg font-semibold text-white">Earlier plans</h2>
                            <p className="mt-1 text-sm leading-6 text-slate-400">These saves still open in the classic planner.</p>
                            <ul className="mt-3 divide-y divide-slate-800 rounded-2xl border border-slate-800">
                                {earlier.map(plan => (
                                    <li key={plan.href}>
                                        <Link href={plan.href} prefetch={false} className="group flex items-center gap-3 rounded-xl px-4 py-3 hover:bg-slate-900 focus-visible:outline-2 focus-visible:outline-cyan-300">
                                            <BookOpen className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
                                            <span className="min-w-0 flex-1 break-words text-sm font-medium text-slate-100 group-hover:text-cyan-200">
                                                {plan.title}
                                                <span className="mt-0.5 block text-xs text-slate-400">{plan.objective ?? "Base quest"}</span>
                                            </span>
                                            <ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                    <section id="classic-guides" className="scroll-mt-24 border-t border-slate-800 pt-4">
                        <Link className={inlineLink} prefetch={false} href={guides ? "/planning/quests" : "/planning/quests?guides=1#classic-guides"}>
                            <BookOpen className="size-4" aria-hidden="true" />
                            {guides ? "Hide classic guides" : "Browse classic quest guides"}
                        </Link>
                        {guides && (
                            <div className="mt-3">
                                {guides.quests.length ? <QuestListClient initialQuests={guides.quests} categories={guides.categories} /> :
                                    <p className="text-sm text-slate-400">No classic guides are published.</p>}
                            </div>
                        )}
                    </section>
                </>
            )}
        </div>
    );
}
