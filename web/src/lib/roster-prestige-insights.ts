import { ChampionClass } from "@prisma/client";
import type { ChampionImages } from "../types/champion";
import { createMcocPrestigeProjector, maxSigForRarity } from "./mcoc-prestige";
import { isSagaChampionTag } from "./saga-champion-tag";
import { normalizeRosterAscensionState } from "@cerebro/core/domain/roster-ascension-state";

export interface RosterPrestigeInsightOptions {
    targetRank: number;
    sigBudget: number;
    rankClassFilter: ChampionClass[];
    sigClassFilter: ChampionClass[];
    rankSagaFilter: boolean;
    sigSagaFilter: boolean;
    sigAwakenedOnly?: boolean;
    limit?: number;
}

export type RosterPrestigeInsightRosterEntry = {
    id: string;
    championId: number;
    stars: number;
    rank: number;
    sigLevel?: number | null;
    ascensionLevel?: number | null;
    isAscended?: boolean | null;
    isAwakened?: boolean | null;
    champion: {
        name: string;
        class: ChampionClass;
        images: ChampionImages;
        tags: Array<{ name: string }>;
    };
};

export type RosterPrestigeRow = {
    ratingSum?: number | null;
    championId: number;
    rarity: number;
    rank: number;
    sig: number;
    prestige: number;
};

export type RosterPrestigeRankUpInsight = {
    championId: number;
    championName: string;
    championClass: ChampionClass;
    championImage: ChampionImages;
    stars: number;
    ascensionLevel: number;
    fromRank: number;
    toRank: number;
    prestigeGain: number;
    accountGain: number;
    reason: RosterPrestigeRecommendationReason;
    globalPrestigeRank: number | null;
    globalPrestigeRankTotal: number | null;
};

export type RosterPrestigeSigInsight = {
    championId: number;
    championName: string;
    championClass: ChampionClass;
    championImage: ChampionImages;
    stars: number;
    ascensionLevel: number;
    rank: number;
    fromSig: number;
    toSig: number;
    prestigeGain: number;
    accountGain: number;
    prestigePerSig: number;
    reason: RosterPrestigeRecommendationReason;
    globalPrestigeRank: number | null;
    globalPrestigeRankTotal: number | null;
};

export type RosterPrestigePotentialInsight = {
    championId: number;
    championName: string;
    championClass: ChampionClass;
    championImage: ChampionImages;
    stars: number;
    ascensionLevel: number;
    fromRank: number;
    toRank: number;
    fromSig: number;
    toSig: number;
    currentPrestige: number;
    targetPrestige: number;
    prestigeGain: number;
    accountGain: number;
    reason: RosterPrestigeRecommendationReason;
    globalPrestigeRank: number | null;
    globalPrestigeRankTotal: number | null;
};

export type RosterPrestigeRecommendationReason = "already_top30" | "enters_top30" | "improves_top30";

export type RosterPrestigeInsights = {
    top30Average: number;
    top30Cutoff: number;
    prestigeMap: Record<string, number>;
    teamRatingMap?: Record<string, number>;
    recommendations: RosterPrestigeRankUpInsight[];
    sigRecommendations: RosterPrestigeSigInsight[];
    potentialRecommendations: RosterPrestigePotentialInsight[];
};

export function calculateRosterPrestigeInsights(
    ownedRoster: RosterPrestigeInsightRosterEntry[],
    prestigeRows: RosterPrestigeRow[],
    options: RosterPrestigeInsightOptions
): RosterPrestigeInsights {
    const roster = ownedRoster.map(entry => ({ ...entry, ...normalizeRosterAscensionState(entry) }));
    if (roster.length === 0) {
        return emptyRosterPrestigeInsights();
    }

    const prestigeProjector = createMcocPrestigeProjector(prestigeRows);

    const getCalculatedPrestige = (champId: number, rarity: number, rank: number, sig: number, ascensionLevel: number = 0): number => {
        return prestigeProjector.project({
            championId: champId,
            rarity,
            rank,
            sigLevel: sig,
            ascensionLevel,
        });
    };
    // Global rankings are display-only. Compute them after sorting and limiting
    // recommendations, since each lookup projects an entire rarity and rank.
    const getGlobalPrestigeRank = (championId: number, rarity: number, rank: number, sig: number) => {
        const result = globalPrestigeRank({
            prestigeRows,
            prestigeProjector,
            championId,
            rarity,
            rank,
            sig,
        });
        return { globalPrestigeRank: result?.rank ?? null, globalPrestigeRankTotal: result?.total ?? null };
    };

    const rosterWithPrestige = roster.map(r => {
        const prestige = getCalculatedPrestige(r.championId, r.stars, r.rank, r.sigLevel || 0, r.ascensionLevel || 0);
        return { ...r, prestige };
    });

    const rosterPrestigeMap: Record<string, number> = {};
    const teamRatingMap: Record<string, number> = {};
    rosterWithPrestige.forEach(r => {
        rosterPrestigeMap[r.id] = r.prestige;
        if (r.stars >= 6 && r.prestige > 0) {
            teamRatingMap[r.id] = prestigeProjector.projectTeamRating({
                championId: r.championId, rarity: r.stars, rank: r.rank,
                sigLevel: r.sigLevel || 0, ascensionLevel: r.ascensionLevel,
            });
        }
    });

    rosterWithPrestige.sort((a, b) => b.prestige - a.prestige);
    const top = rosterWithPrestige.slice(0, 30);
    const sum = top.reduce((total, entry) => total + entry.prestige, 0);
    const top30Average = Math.round(sum / top.length);
    const top30Cutoff = top[top.length - 1].prestige;
    const currentTop30Ids = new Set(top.map(r => r.id));
    // Only one slot can change in a single-upgrade simulation. Keep the sum
    // unrounded until the end and allow the 31st entry to take a vacated slot.
    const accountGain = (id: string, projected: number) => {
        const change = currentTop30Ids.has(id)
            ? Math.max(projected, rosterWithPrestige[30]?.prestige ?? 0) - rosterPrestigeMap[id]
            : Math.max(0, projected - top30Cutoff);
        return Math.round((sum + change) / top.length) - top30Average;
    };

    const candidates = roster.filter(r => {
        if (options.rankClassFilter.length > 0 && !options.rankClassFilter.includes(r.champion.class)) return false;
        if (options.rankSagaFilter && !r.champion.tags.some(isSagaChampionTag)) return false;
        if (r.stars === 7) return r.rank < Math.min(options.targetRank, 6);
        if (r.stars === 6) return r.rank < 5;
        if (r.stars === 5) return r.rank < 5;
        return false;
    });

    const allRecommendations = candidates.map(c => {
        const nextPrestige = getCalculatedPrestige(c.championId, c.stars, c.rank + 1, c.sigLevel || 0, c.ascensionLevel || 0);
        if (nextPrestige === 0) return null;

        const currentPrestige = rosterPrestigeMap[c.id] || 0;
        const delta = accountGain(c.id, nextPrestige);

        return {
            championId: c.championId,
            championName: c.champion.name,
            championClass: c.champion.class,
            championImage: c.champion.images,
            stars: c.stars,
            ascensionLevel: c.ascensionLevel || 0,
            fromRank: c.rank,
            toRank: c.rank + 1,
            prestigeGain: nextPrestige - currentPrestige,
            accountGain: delta,
            reason: recommendationReason({
                isCurrentlyTop30: currentTop30Ids.has(c.id),
                projectedPrestige: nextPrestige,
                top30Cutoff,
            }),
            sig: c.sigLevel || 0,
        };
    }).filter((r): r is NonNullable<typeof r> => r !== null && r.accountGain > 0);

    const recommendations = allRecommendations
        .sort((a, b) => b.accountGain - a.accountGain)
        .slice(0, options.limit || 5)
        .map(({ sig, ...r }) => ({ ...r, ...getGlobalPrestigeRank(r.championId, r.stars, r.toRank, sig) }));

    const potentialRecommendations = roster.map(c => {
        if (options.rankClassFilter.length > 0 && !options.rankClassFilter.includes(c.champion.class)) return null;
        if (options.rankSagaFilter && !c.champion.tags.some(isSagaChampionTag)) return null;
        if (c.stars < 5) return null;

        const toRank = targetPotentialRank(c, options);
        const fromSig = c.sigLevel || 0;
        const toSig = maxSigForRarity(c.stars);
        const targetPrestige = getCalculatedPrestige(c.championId, c.stars, toRank, toSig, c.ascensionLevel || 0);
        if (targetPrestige === 0) return null;

        const currentPrestige = rosterPrestigeMap[c.id] || 0;
        if (targetPrestige <= currentPrestige) return null;

        const delta = accountGain(c.id, targetPrestige);
        if (delta <= 0) return null;

        return {
            championId: c.championId,
            championName: c.champion.name,
            championClass: c.champion.class,
            championImage: c.champion.images,
            stars: c.stars,
            ascensionLevel: c.ascensionLevel || 0,
            fromRank: c.rank,
            toRank,
            fromSig,
            toSig,
            currentPrestige,
            targetPrestige,
            prestigeGain: targetPrestige - currentPrestige,
            accountGain: delta,
            reason: recommendationReason({
                isCurrentlyTop30: currentTop30Ids.has(c.id),
                projectedPrestige: targetPrestige,
                top30Cutoff,
            }),
        };
    }).filter(r => r !== null)
        .sort((a, b) =>
            b.accountGain - a.accountGain ||
            b.targetPrestige - a.targetPrestige ||
            b.prestigeGain - a.prestigeGain ||
            a.championName.localeCompare(b.championName)
        )
        .slice(0, options.limit || 5)
        .map(r => ({ ...r, ...getGlobalPrestigeRank(r.championId, r.stars, r.toRank, r.toSig) }));

    const sigCandidates = roster.filter(r => {
        if (options.sigClassFilter.length > 0 && !options.sigClassFilter.includes(r.champion.class)) return false;
        if (options.sigSagaFilter && !r.champion.tags.some(isSagaChampionTag)) return false;

        const isDupped = r.isAwakened && (r.sigLevel || 0) > 0;
        if (options.sigAwakenedOnly && !isDupped) return false;

        if ((r.sigLevel || 0) >= maxSigForRarity(r.stars)) return false;
        if (r.stars === 7) return true;
        if (r.stars === 6 && r.rank >= 4) return true;
        return false;
    });

    let sigRecommendations: RosterPrestigeSigInsight[] = [];

    if (options.sigBudget > 0) {
        const simState = rosterWithPrestige.map(r => ({ ...r, currentSig: r.sigLevel || 0, currentPrestige: r.prestige }));
        const addedSigs: Record<string, number> = {};

        for (let i = 0; i < options.sigBudget; i++) {
            let bestMove: { rosterIndex: number, gain: number, newPrestige: number } | null = null;
            const sortedState = [...simState].sort((a, b) => b.currentPrestige - a.currentPrestige);

            for (const cand of sigCandidates) {
                const idx = simState.findIndex(r => r.id === cand.id);
                const charState = simState[idx];

                if (charState.currentSig >= maxSigForRarity(cand.stars)) continue;

                const nextPrestige = getCalculatedPrestige(cand.championId, cand.stars, cand.rank, charState.currentSig + 1, cand.ascensionLevel || 0);
                if (nextPrestige <= charState.currentPrestige) continue;

                let moveGain = 0;
                const isInTop30 = sortedState.findIndex(s => s.id === cand.id) < 30;

                if (isInTop30) {
                    moveGain = nextPrestige - charState.currentPrestige;
                } else {
                    const p30 = sortedState[29]?.currentPrestige || 0;
                    if (nextPrestige > p30) {
                        moveGain = nextPrestige - p30;
                    }
                }

                if (moveGain > 0 && (!bestMove || moveGain > bestMove.gain)) {
                    bestMove = { rosterIndex: idx, gain: moveGain, newPrestige: nextPrestige };
                }
            }

            if (!bestMove) break;

            const target = simState[bestMove.rosterIndex];
            target.currentSig += 1;
            target.currentPrestige = bestMove.newPrestige;
            addedSigs[target.id] = (addedSigs[target.id] || 0) + 1;
        }

        sigRecommendations = Object.entries(addedSigs).map(([id, added]) => {
            const original = rosterWithPrestige.find(r => r.id === id)!;
            const finalSig = (original.sigLevel || 0) + added;
            const finalPrestige = getCalculatedPrestige(original.championId, original.stars, original.rank, finalSig, original.ascensionLevel || 0);
            const delta = accountGain(id, finalPrestige);
            const efficiency = delta / added;

            return {
                championId: original.championId,
                championName: original.champion.name,
                championClass: original.champion.class,
                championImage: original.champion.images,
                stars: original.stars,
                ascensionLevel: original.ascensionLevel || 0,
                rank: original.rank,
                fromSig: original.sigLevel || 0,
                toSig: finalSig,
                prestigeGain: finalPrestige - original.prestige,
                accountGain: delta,
                prestigePerSig: parseFloat(efficiency.toFixed(2)),
                reason: recommendationReason({
                    isCurrentlyTop30: currentTop30Ids.has(original.id),
                    projectedPrestige: finalPrestige,
                    top30Cutoff,
                }),
                ...getGlobalPrestigeRank(original.championId, original.stars, original.rank, finalSig),
            };
        }).sort((a, b) => b.accountGain - a.accountGain);
    } else {
        sigRecommendations = sigCandidates.map(c => {
            const maxSig = maxSigForRarity(c.stars);
            const nextPrestige = getCalculatedPrestige(c.championId, c.stars, c.rank, maxSig, c.ascensionLevel || 0);
            if (nextPrestige === 0) return null;

            const currentPrestige = rosterPrestigeMap[c.id] || 0;
            const sigsNeeded = maxSig - (c.sigLevel || 0);
            const delta = accountGain(c.id, nextPrestige);
            const prestigeGain = nextPrestige - currentPrestige;
            const efficiency = sigsNeeded > 0 ? delta / sigsNeeded : 0;

            return {
                championId: c.championId,
                championName: c.champion.name,
                championClass: c.champion.class,
                championImage: c.champion.images,
                stars: c.stars,
                ascensionLevel: c.ascensionLevel || 0,
                rank: c.rank,
                fromSig: c.sigLevel || 0,
                toSig: maxSig,
                prestigeGain,
                accountGain: delta,
                prestigePerSig: parseFloat(efficiency.toFixed(2)),
                reason: recommendationReason({
                    isCurrentlyTop30: currentTop30Ids.has(c.id),
                    projectedPrestige: nextPrestige,
                    top30Cutoff,
                }),
            };
        }).filter((r): r is NonNullable<typeof r> => r !== null && r.accountGain > 0)
            .sort((a, b) => b.accountGain - a.accountGain)
            .slice(0, options.limit || 5)
            .map(r => ({ ...r, ...getGlobalPrestigeRank(r.championId, r.stars, r.rank, r.toSig) }));
    }

    return {
        top30Average,
        top30Cutoff,
        prestigeMap: rosterPrestigeMap,
        teamRatingMap,
        recommendations,
        sigRecommendations,
        potentialRecommendations,
    };
}

function emptyRosterPrestigeInsights(): RosterPrestigeInsights {
    return {
        top30Average: 0,
        top30Cutoff: 0,
        prestigeMap: {},
        recommendations: [],
        sigRecommendations: [],
        potentialRecommendations: [],
    };
}

function targetPotentialRank(
    entry: Pick<RosterPrestigeInsightRosterEntry, "stars" | "rank">,
    options: Pick<RosterPrestigeInsightOptions, "targetRank">
) {
    if (entry.stars === 7) return Math.max(entry.rank, Math.min(options.targetRank, 6));
    if (entry.stars === 6 || entry.stars === 5) return Math.max(entry.rank, 5);
    return entry.rank;
}

function recommendationReason({
    isCurrentlyTop30,
    projectedPrestige,
    top30Cutoff,
}: {
    isCurrentlyTop30: boolean;
    projectedPrestige: number;
    top30Cutoff: number;
}): RosterPrestigeRecommendationReason {
    if (isCurrentlyTop30) return "improves_top30";
    return projectedPrestige > top30Cutoff ? "enters_top30" : "already_top30";
}

function globalPrestigeRank({
    prestigeRows,
    prestigeProjector,
    championId,
    rarity,
    rank,
    sig,
}: {
    prestigeRows: RosterPrestigeRow[];
    prestigeProjector: ReturnType<typeof createMcocPrestigeProjector>;
    championId: number;
    rarity: number;
    rank: number;
    sig: number;
}) {
    const championIds = [...new Set(prestigeRows
        .filter(row => row.rarity === rarity && row.rank === rank)
        .map(row => row.championId))];

    const rows = championIds
        .map(rowChampionId => ({
            championId: rowChampionId,
            prestige: prestigeProjector.project({
                championId: rowChampionId,
                rarity,
                rank,
                sigLevel: sig,
            }),
        }))
        .filter(row => row.prestige > 0)
        .sort((a, b) => b.prestige - a.prestige || a.championId - b.championId);

    const index = rows.findIndex(row => row.championId === championId);
    if (index === -1) return null;
    return { rank: index + 1, total: rows.length };
}
