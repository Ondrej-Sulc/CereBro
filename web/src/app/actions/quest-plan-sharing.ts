'use server'

import type { Prisma } from "@prisma/client";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { getPublicLegacyRunSummary } from "@/lib/explorer-quest-runs/server";
import { prisma } from "@/lib/prisma";
import { withQuestAvatar } from "@/lib/quest-avatars";
import { hasExactLegacyScope, importedPlanHref, legacyLinkSelect, projectPublicBaseRoute } from "@/lib/quest-plan-links";
import { ensureShareablePlayerQuestPlan, type LegacyWriteScope } from "@/lib/quest-planning-mutation";
import { withActionContext } from "@/lib/with-request-context";
import { getQuestPlanById } from "./quest-catalog";

const profileProgress = {
    OR: [
        { selectedChampionId: { not: null } },
        { prefightChampionId: { not: null } },
        { revivesUsed: { gt: 0 } },
    ],
} satisfies Prisma.PlayerQuestEncounterWhereInput;

const savedChampion = {
    id: true, name: true, shortName: true, images: true, class: true,
} satisfies Prisma.ChampionSelect;

// The original Share action only issued base addresses. A new private link
// for a challenge does not create an old address or a profile listing.
const publicPlan = {
    questPlan: { status: "VISIBLE" }, scopeKey: "base", questObjectiveId: null,
} satisfies Prisma.PlayerQuestPlanWhereInput;

// An existing share-by-ID is not consent to add a previously blank or
// route-only plan to the public profile.
const onProfile = {
    encounters: { some: profileProgress },
    OR: [
        { explorerRun: null },
        { explorerRun: { shareToken: { not: null } } },
    ],
} satisfies Prisma.PlayerQuestPlanWhereInput;

async function readPublicPlan(where: Prisma.PlayerQuestPlanWhereInput) {
    const plan = await prisma.playerQuestPlan.findFirst({
        where: { AND: [publicPlan, where] },
        select: legacyLinkSelect,
    });
    if (!plan || !hasExactLegacyScope(plan)) return null;
    if (plan.explorerRun) {
        const shared = await getPublicLegacyRunSummary(plan.id);
        const redirectTo = importedPlanHref(plan, { shared });
        return redirectTo ? { kind: "redirect" as const, redirectTo } : null;
    }

    // Recheck identity and the absence of an import before reading old picks.
    const [quest, saved] = await Promise.all([
        getQuestPlanById(plan.questPlanId),
        prisma.playerQuestPlan.findUnique({
            where: {
                id: plan.id, playerId: plan.playerId, questPlanId: plan.questPlanId,
                scopeKey: plan.scopeKey, questObjectiveId: plan.questObjectiveId,
                explorerRun: null, AND: [publicPlan, where],
            },
            select: {
                player: { select: { ingameName: true, avatar: true } },
                encounters: {
                    select: {
                        questEncounterId: true, selectedChampionId: true, selectedChampionStars: true,
                        prefightChampionId: true, prefightChampionStars: true, revivesUsed: true,
                        selectedChampion: { select: savedChampion }, prefightChampion: { select: savedChampion },
                    },
                },
                synergyChampions: { select: { championId: true, champion: { select: savedChampion } } },
                routeChoices: { select: { questRouteSectionId: true, questRoutePathId: true } },
            },
        }),
    ]);
    if (!quest || !saved || quest.id !== plan.questPlanId || quest.status !== "VISIBLE") return null;
    const route = projectPublicBaseRoute(quest, saved.routeChoices);
    if (!route) return null;

    // The old read-only timeline expects a roster-shaped lookup. Build it from
    // the saved rarity and public champion art only, never the owner's live roster.
    type Pick = NonNullable<(typeof saved.encounters)[number]["selectedChampion"]>;
    const roster = new Map<string, { id: string; championId: number; champion: Pick; stars: number; rank: number }>();
    function addPick(key: string, champion: Pick | null, stars: number | null) {
        if (champion) roster.set(key, {
            id: `pick-${champion.id}-${stars ?? 0}`, championId: champion.id, champion, stars: stars ?? 0, rank: 0,
        });
    }
    const encounters = saved.encounters.filter(e => route.activeEncounterIds.has(e.questEncounterId)).map(e => {
        addPick(e.questEncounterId, e.selectedChampion, e.selectedChampionStars);
        addPick(`prefight:${e.questEncounterId}`, e.prefightChampion, e.prefightChampionStars);
        return {
            questEncounterId: e.questEncounterId, selectedChampionId: e.selectedChampionId,
            selectedChampionStars: e.selectedChampionStars, prefightChampionId: e.prefightChampionId,
            prefightChampionStars: e.prefightChampionStars, revivesUsed: e.revivesUsed,
        };
    });
    return {
        kind: "classic" as const,
        player: withQuestAvatar(saved.player),
        questPlan: {
            ...quest,
            creators: [],
            objectives: [],
            encounters: quest.encounters.map(encounter => ({
                ...encounter,
                objectiveRecommendationSets: [],
            })),
        },
        questObjective: null,
        encounters,
        rosterMap: Object.fromEntries(roster),
        synergyChampions: saved.synergyChampions,
        routeChoices: route.routeChoices,
    };
}

export const getPlayerQuestPlanForViewing = withActionContext('getPlayerQuestPlanForViewing', async (id: string) => {
    if (typeof id !== "string" || !id.trim()) return null;
    return readPublicPlan({ id });
});

export const getProfileQuestPlanForViewing = withActionContext('getProfileQuestPlanForViewing', async (
    playerId: string, questPlanId: string, plan?: string | string[], objective?: string | string[],
) => {
    if (typeof playerId !== "string" || !playerId || typeof questPlanId !== "string" || !questPlanId ||
        (plan !== undefined && (typeof plan !== "string" || !plan.trim())) ||
        objective !== undefined) return null;
    // A public slug cannot identify an old grant. Unscoped URLs are always base.
    return readPublicPlan({ playerId, questPlanId, ...onProfile, ...(plan !== undefined && { id: plan }) });
});

/** Return only the four recent rows rendered on the public profile. */
export const getPlayerQuestPlansForProfile = withActionContext('getPlayerQuestPlansForProfile', async (playerId: string) => {
    if (typeof playerId !== "string" || !playerId.trim()) return [];
    const plans = await prisma.playerQuestPlan.findMany({
        // Enabling a private challenge link is not a request for public discovery.
        where: { playerId, AND: [publicPlan, onProfile] },
        select: {
            ...legacyLinkSelect,
            questPlan: {
                select: {
                    id: true, title: true, bannerUrl: true, bannerFit: true, bannerPosition: true,
                    teamLimit: true, category: { select: { name: true } }, minStarLevel: true,
                    maxStarLevel: true, requiredClasses: true, _count: { select: { encounters: true } },
                },
            },
            _count: { select: { encounters: { where: profileProgress } } },
        },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    });

    const visible = [];
    for (const plan of plans) {
        if (plan.playerId !== playerId || plan.questPlan.id !== plan.questPlanId ||
            plan.scopeKey !== "base" || !hasExactLegacyScope(plan)) continue;
        const shared = plan.explorerRun ? await getPublicLegacyRunSummary(plan.id) : null;
        if (plan.explorerRun && !importedPlanHref(plan, { shared })) continue;

        const { _count, ...quest } = plan.questPlan;
        visible.push({
            id: plan.id,
            questPlan: quest,
            runTitle: shared?.title ?? null,
            // A linked snapshot's fight counts and progress no longer describe the current run.
            fightCount: shared ? null : _count.encounters,
            picked: shared ? null : plan._count.encounters,
        });
        if (visible.length === 4) break;
    }
    return visible;
});

export const getShareablePlanId = withActionContext('getShareablePlanId', async (
    questPlanId: string, scope: LegacyWriteScope | null,
) => {
    const actor = await getUserPlayerWithAlliance();
    if (!actor) throw new Error("Unauthorized");
    return ensureShareablePlayerQuestPlan({ actor, scope }, questPlanId);
});
