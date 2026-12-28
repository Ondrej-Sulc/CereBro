'use server'

import { curatedNodeModifierSelect } from "@cerebro/core/domain/node-modifiers/native-icons";
import { getUserPlayerWithAlliance, requireBotAdmin } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { questAvatarUrl, withQuestVideoCredits } from "@/lib/quest-avatars";
import { projectPublicBaseRoute } from "@/lib/quest-plan-links";
import { withActionContext } from "@/lib/with-request-context";
import type { CreatorInfo, QuestSummary, QuestWithRelations } from "@/types/quests";
import { ChampionClass, QuestPlanStatus, type Prisma } from "@prisma/client";
import { unstable_cache } from "next/cache";

const creatorSelect = {
    id: true, discordId: true, activeProfileId: true,
    profiles: { select: { id: true, isActive: true, ingameName: true, alliance: { select: { name: true } } } }
} satisfies Prisma.BotUserSelect;

type Creator = Prisma.BotUserGetPayload<{ select: typeof creatorSelect }>;

async function creatorCredits(creators: Creator[], editor = false) {
    const accounts = creators.length ? await prisma.account.findMany({
        where: { provider: "discord", providerAccountId: { in: [...new Set(creators.map(c => c.discordId))] } },
        select: { providerAccountId: true, user: { select: { name: true, image: true } } },
    }) : [];
    const users = new Map(accounts.map(account => [account.providerAccountId, account.user]));
    return (creator: Creator, index: number): CreatorInfo => {
        const profile = creator.profiles.find(p => p.id === creator.activeProfileId) ||
            creator.profiles.find(p => p.isActive) || creator.profiles[0];
        const user = users.get(creator.discordId);
        return {
            // Only the editor needs the account key for updating credits.
            id: editor ? creator.id : "credit-" + index,
            name: user?.name || profile?.ingameName || "Unknown",
            image: questAvatarUrl(user?.image),
            allianceTag: profile?.alliance?.name ?? null,
        };
    };
}

export const getQuestCategories = unstable_cache(
    async () => prisma.questCategory.findMany({ orderBy: { order: 'asc' } }),
    ['quest-categories'],
    { tags: ['quest-categories'] }
);

const basePlans = { scopeKey: "base", questObjectiveId: null, explorerRun: null } satisfies Prisma.PlayerQuestPlanWhereInput;

export const getQuestPlans = withActionContext('getQuestPlans', async (
    categoryId?: string, status?: QuestPlanStatus, currentPlayerId?: string
): Promise<QuestSummary[]> => {
    if (status !== QuestPlanStatus.VISIBLE) await requireBotAdmin("MANAGE_QUESTS");
    if (currentPlayerId && (await getUserPlayerWithAlliance())?.id !== currentPlayerId) throw new Error("Unauthorized");

    // Visibility, ports and sharing can change independently of catalog edits.
    const plans = await prisma.questPlan.findMany({
        where: { categoryId: categoryId || undefined, status },
        orderBy: { createdAt: 'desc' },
        omit: { creatorId: true },
        include: {
            category: true,
            creator: { select: { ingameName: true } },
            creators: { select: creatorSelect },
            requiredTags: true,
            encounters: { select: { id: true } },
            playerPlans: {
                where: { ...basePlans, isFeatured: true },
                select: { player: { select: { id: true, ingameName: true, avatar: true, botUserId: true } } }
            },
            _count: { select: { playerPlans: { where: basePlans } } },
        }
    });
    const [credit, progress] = await Promise.all([
        creatorCredits(plans.flatMap(plan => plan.creators)),
        currentPlayerId ? prisma.playerQuestPlan.findMany({
            where: {
                ...basePlans, playerId: currentPlayerId, questPlanId: { in: plans.map(p => p.id) },
                questPlan: { status: QuestPlanStatus.VISIBLE }
            },
            select: {
                questPlanId: true,
                _count: { select: { encounters: { where: { OR: [
                    { selectedChampionId: { not: null } }, { prefightChampionId: { not: null } }
                ] } } } },
            },
        }) : [],
    ]);
    const picked = new Map(progress.map(plan => [plan.questPlanId, plan._count.encounters]));
    return plans.map(({ creator, creators, playerPlans, ...quest }) => {
        const creatorIds = new Set(creators.map(c => c.id));
        return {
            ...quest,
            creator: !creators.length && creator ? { ingameName: creator.ingameName } : null,
            creators: creators.map(credit),
            featuredPlayers: playerPlans
                .filter(({ player }) => !player.botUserId || !creatorIds.has(player.botUserId))
                .map(({ player: { id, ingameName, avatar } }) => ({ id, ingameName, avatar: questAvatarUrl(avatar) })),
            personalProgress: picked.get(quest.id) ?? 0,
        };
    });
});

export async function getQuestPlanById(id: string, editor = false): Promise<QuestWithRelations | null> {
    if (editor) await requireBotAdmin("MANAGE_QUESTS");
    const stored = await prisma.questPlan.findUnique({
        where: { id, ...(editor ? {} : { status: QuestPlanStatus.VISIBLE }) },
        omit: { creatorId: true },
        include: {
            category: true,
            requiredTags: true,
            objectives: {
                where: editor ? undefined : { isVisible: true },
                orderBy: { order: 'asc' },
                include: {
                    requiredTags: true,
                    routeChoices: true,
                    routeRecommendations: {
                        orderBy: { order: 'asc' },
                        include: {
                            choices: true
                        }
                    },
                    endpointEncounter: {
                        select: { id: true, sequence: true, defender: { select: { name: true } } }
                    }
                }
            },
            routeSections: {
                orderBy: { order: 'asc' },
                include: {
                    parentPath: {
                        include: {
                            section: {
                                select: { id: true, title: true }
                            }
                        }
                    },
                    paths: {
                        orderBy: { order: 'asc' },
                        include: {
                            encounters: {
                                select: { id: true },
                                orderBy: { sequence: 'asc' }
                            }
                        }
                    }
                }
            },
            creators: { select: creatorSelect },
            encounters: {
                orderBy: { sequence: 'asc' },
                include: {
                    defender: true,
                    requiredTags: true,
                    recommendedChampions: {
                        where: { isPlayable: true }
                    },
                    objectiveRecommendationSets: {
                        where: { objective: { questPlanId: id, ...(editor ? {} : { isVisible: true }) } },
                        include: {
                            champions: {
                                where: { champion: { isPlayable: true } },
                                orderBy: { order: 'asc' },
                                include: {
                                    champion: true
                                }
                            }
                        }
                    },
                    videos: {
                        select: {
                            videoUrl: true,
                            playerId: editor,
                            player: {
                                select: {
                                    ingameName: true,
                                    avatar: true,
                                }
                            }
                        }
                    },
                    nodes: {
                        include: {
                            nodeModifier: { select: curatedNodeModifierSelect }
                        }
                    }
                }
            },
            _count: {
                select: {
                    playerPlans: { where: basePlans }
                }
            }
        }
    });

    if (!stored) return null;
    const credit = await creatorCredits(stored.creators, editor);
    return {
        ...stored,
        encounters: stored.encounters.map(withQuestVideoCredits),
        creators: stored.creators.map(credit),
    };
}

// The same visibility and identity predicate applies to all legacy pick reads.
// A ported snapshot is never a fallback for an Explorer run, even in aggregate.
function visiblePlanScope(questPlanId: string, scopeKey: string): Prisma.PlayerQuestPlanWhereInput | null {
    if (typeof questPlanId !== "string" || !questPlanId || typeof scopeKey !== "string") return null;
    const visible = { questPlanId, questPlan: { status: QuestPlanStatus.VISIBLE } };
    // The legacy UI never issued objective-specific shares. Keep those
    // picks private, including when a caller knows the objective's ID.
    return scopeKey === "base" ? { ...visible, ...basePlans } : null;
}

/**
 * Aggregate champion pick counts per encounter for a quest plan.
 * Returns a map: encounterId -> { championId, count, champion }[] sorted by count desc.
 */
export type PopularCounter = {
    championId: number;
    count: number;
    champion: ChampionCounterData;
};
export type PopularCountersMap = Record<string, PopularCounter[]>;
export type ChampionCounterData = {
    id: number;
    name: string;
    shortName: string;
    class: ChampionClass;
    images: unknown;
};

export const getEncounterPopularCounters = async (questPlanId: string, scopeKey: string = "base"): Promise<PopularCountersMap> => {
    const scope = visiblePlanScope(questPlanId, scopeKey);
    if (!scope) return {};
    // Get total player plans to determine a sensible dynamic threshold
    const totalPlayers = await prisma.playerQuestPlan.count({
        where: scope
    });

    // Threshold: At least 3 picks, or 2% of players (capped at 50 to avoid hiding consensus)
    const threshold = Math.min(50, Math.max(3, Math.floor(totalPlayers * 0.02)));

    const results = await prisma.playerQuestEncounter.groupBy({
        by: ['questEncounterId', 'selectedChampionId'],
        where: {
            questPlanId,
            playerQuestPlan: scope,
            selectedChampionId: { not: null }
        },
        _count: { selectedChampionId: true },
        having: {
            selectedChampionId: {
                _count: {
                    gte: threshold
                }
            }
        }
    });

    // We need full champion objects for the popular counters
    const championIds = Array.from(new Set(results.map(r => r.selectedChampionId).filter((id): id is number => id !== null)));
    const champions = await prisma.champion.findMany({
        where: { id: { in: championIds } },
        select: { id: true, name: true, shortName: true, class: true, images: true }
    });

    const map: PopularCountersMap = {};
    for (const row of results) {
        if (!row.selectedChampionId) continue;
        if (!map[row.questEncounterId]) map[row.questEncounterId] = [];

        const champion = champions.find(c => c.id === row.selectedChampionId);
        if (!champion) continue;

        map[row.questEncounterId].push({
            championId: row.selectedChampionId,
            count: row._count.selectedChampionId,
            champion
        });
    }

    // Sort each encounter's picks by count descending
    for (const encId of Object.keys(map)) {
        map[encId].sort((a, b) => b.count - a.count);
    }

    return map;

};

export type PickCounterWithChampion = {
    championId: number;
    count: number;
    champion: ChampionCounterData;
    pickedBy?: { id: string; name: string; avatar: string | null }[];
};

export type EnhancedCountersMap = Record<string, PickCounterWithChampion[]>;

const pickChampionSelect = {
    id: true, name: true, shortName: true, class: true, images: true,
} satisfies Prisma.ChampionSelect;

async function collectPicks(questPlanId: string, scope: Prisma.PlayerQuestPlanWhereInput): Promise<EnhancedCountersMap> {
    const picked = { selectedChampionId: { not: null }, questPlanId };
    const quest = await prisma.questPlan.findUnique({
        where: { id: questPlanId, status: QuestPlanStatus.VISIBLE },
        select: {
            routeSections: {
                orderBy: { order: "asc" },
                select: {
                    id: true, parentPathId: true,
                    paths: { orderBy: { order: "asc" }, select: { id: true } },
                },
            },
            encounters: { select: { id: true, routePathId: true, sequence: true } },
            playerPlans: {
                where: {
                    ...scope,
                    OR: [{ encounters: { some: picked } }, { synergyChampions: { some: {} } }],
                },
                select: {
                    player: { select: { id: true, ingameName: true, avatar: true } },
                    routeChoices: { select: { questRouteSectionId: true, questRoutePathId: true } },
                    encounters: {
                        where: picked,
                        select: { questEncounterId: true, selectedChampion: { select: pickChampionSelect } },
                    },
                    synergyChampions: { select: { champion: { select: pickChampionSelect } } },
                },
            },
        },
    });
    if (!quest) return {};

    const counters: EnhancedCountersMap = {};
    for (const { player, encounters, synergyChampions, routeChoices } of quest.playerPlans) {
        const route = projectPublicBaseRoute(quest, routeChoices);
        if (!route) continue;
        const profile = { id: player.id, name: player.ingameName, avatar: questAvatarUrl(player.avatar) };
        function add(location: string, champion: ChampionCounterData) {
            const picks = counters[location] ??= [];
            const existing = picks.find(pick => pick.championId === champion.id);
            if (existing) {
                existing.count++;
                existing.pickedBy?.push(profile);
            } else {
                picks.push({ championId: champion.id, champion, count: 1, pickedBy: [profile] });
            }
        }
        // One plan per player and scope, and one saved selection per encounter.
        for (const encounter of encounters) {
            if (encounter.selectedChampion && route.activeEncounterIds.has(encounter.questEncounterId)) {
                add(encounter.questEncounterId, encounter.selectedChampion);
            }
        }
        for (const { champion } of synergyChampions) add("SYNERGY", champion);
    }
    for (const picks of Object.values(counters)) picks.sort((a, b) => b.count - a.count);
    return counters;
}

export const getEncounterFeaturedPicks = async (questPlanId: string, scopeKey: string = "base"): Promise<EnhancedCountersMap> => {
    const scope = visiblePlanScope(questPlanId, scopeKey);
    return scope ? collectPicks(questPlanId, { ...scope, isFeatured: true }) : {};
};

export const getEncounterAlliancePicks = async (
    questPlanId: string, allianceId: string, excludePlayerId?: string, scopeKey: string = "base"
): Promise<EnhancedCountersMap> => {
    const scope = visiblePlanScope(questPlanId, scopeKey);
    if (!scope) return {};
    const actor = await getUserPlayerWithAlliance();
    if (!actor?.allianceId || actor.allianceId !== allianceId || (excludePlayerId && excludePlayerId !== actor.id)) return {};
    return collectPicks(questPlanId, {
        ...scope,
        player: { allianceId, id: excludePlayerId ? { not: actor.id } : undefined },
    });
};
