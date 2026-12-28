import { isDeepStrictEqual } from "node:util";
import { getFightRecordings, canViewFightRecording } from '@cerebro/core/domain/war-recordings';
import { attemptLabel, creditLabel, fightCredit, isSolo } from '@cerebro/core/domain/war-attempts';
import { prisma } from "@/lib/prisma";
import { clearCache, getFromCache } from "@/lib/cache";
import { getChampionImageUrl } from "@/lib/championHelper";
import { getNodeCategory, getNodeTypeMultiplier } from "@cerebro/core/data/war-planning/path-logic";
import { ChampionImages } from "@/types/champion";
import { PlayerStats, ChampionStat, NodeStat } from "./types";
import { DetailedPlacementStat } from "./deep-dive-types";
import { getGlobalDifficulties, calculateFightScore, calculateSoloBonus, normalizeRatings, DifficultyRatings } from "@/lib/war-rating";
import { summarizeWarDeaths, type WarDeathSummary } from "@/lib/war-death-summary";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";

export interface SeasonData {
    warDeathSummaries: WarDeathSummary[];
    bgStats: Record<number, Record<string, PlayerStats>>;
    bgTotals: Record<number, { fights: number; deaths: number }>;
    deathDistribution: { path: number; miniBoss: number; boss: number };
    topDefenders: ChampionStat[];
    topAttackers: ChampionStat[];
    hardestNodes: NodeStat[];
    placementStats: DetailedPlacementStat[];
    totalWars: number;
    mapTypes: Set<string>;
    allPlayers: PlayerStats[];
    globalFights: number;
    globalDeaths: number;
    globalSoloRate: number;
    averageRating: number;
}

export async function getSeasonData(allianceId: string, selectedSeason: number): Promise<SeasonData> {
    const viewer = await getUserPlayerWithAlliance();
    if (!viewer?.allianceId || viewer.allianceId !== allianceId) throw new Error("Alliance membership required");

    // Planner writes and report reads can run in separate Next.js workers. Check the
    // original rows' revisions before reusing the larger five-minute report cache.
    const where = { season: selectedSeason, allianceId, status: { not: 'PLANNING' as const }, warNumber: { not: null } };
    const cacheKey = `season-wars-${selectedSeason}-${allianceId}`;
    const readWars = () => getFromCache(cacheKey, 300, () =>
            prisma.war.findMany({
                where,
                include: {
                    fights: {
                        include: {
                            player: true,
                            attacker: { include: { tags: true } },
                            defender: { include: { tags: true } },
                            node: true,
                            video: true,
                            recordings: { include: { video: true } }
                        }
                    }
                }
            })
    );
    const [cachedWars, revision, allTactics] = await Promise.all([
        readWars(),
        prisma.warFight.aggregate({
            where: { war: where, attemptOfId: null, attemptRevision: { gt: 0 } },
            _sum: { attemptRevision: true },
        }),
        getFromCache(`season-tactics-${selectedSeason}`, 3600, () => 
            prisma.warTactic.findMany({
                where: { season: selectedSeason },
                include: { attackTag: true, defenseTag: true }
            })
        )
    ]);

    const cachedRevision = cachedWars.reduce((total, war) => total + war.fights.reduce(
      (sum, fight) => sum + (fight.attemptOfId ? 0 : (fight.attemptRevision ?? 0)), 0), 0);
    const stale = cachedRevision !== (revision._sum.attemptRevision ?? 0);
    if (stale) clearCache(cacheKey);
    const rawWars = stale ? await readWars() : cachedWars;
    const wars = rawWars.map(war => ({ ...war, fights: war.fights.map(fight => {
      const videos = getFightRecordings(fight).filter(video => canViewFightRecording(video, allianceId, viewer));
      return { ...fight, video: videos[0] || null, videoId: videos[0]?.id || null, videoIds: videos.map(video => video.id) };
    }) }));

    const warDeathSummaries = summarizeWarDeaths(wars);
  
    // Fetch difficulty ratings for all war tiers in this season
    const warTiers = [...new Set(wars.map(w => w.warTier))];
    const difficultyByTier = new Map<number, DifficultyRatings>();
    await Promise.all(warTiers.map(async (tier) => {
      const difficulties = await getGlobalDifficulties(tier);
      difficultyByTier.set(tier, difficulties);
    }));

    // Process Data
    const bgStats: Record<number, Record<string, PlayerStats>> = {
      1: {},
      2: {},
      3: {}
    };
    
    const bgTotals: Record<number, { fights: number; deaths: number }> = {
      1: { fights: 0, deaths: 0 },
      2: { fights: 0, deaths: 0 },
      3: { fights: 0, deaths: 0 }
    };
    for (const war of warDeathSummaries) {
        for (const bg of war.battlegroups) bgTotals[bg.battlegroup].deaths += bg.deaths;
    }

    const deathDistribution = {
        path: 0,
        miniBoss: 0,
        boss: 0
    };

    const defenderStats = new Map<number, ChampionStat>();
    const attackerStats = new Map<number, ChampionStat>();
    const nodeStats = new Map<number, NodeStat>();
    const placementStats: DetailedPlacementStat[] = [];

    // Flight sends shared objects by reference. Reuse equal artwork across both roles in this report.
    const imagesByChampion = new Map<number, ChampionImages>();
    function placementImages(champion: { id: number; images: unknown }): ChampionImages {
        const images = champion.images as ChampionImages;
        // A Flight reference can cost more than an empty or single-portrait record after gzip.
        if (!images || Object.keys(images).length < 2) return images;

        const existing = imagesByChampion.get(champion.id);
        if (existing && isDeepStrictEqual(existing, images)) return existing;

        imagesByChampion.set(champion.id, images);
        return images;
    }
  
    const totalWars = wars.length;
    const mapTypes = new Set<string>();
  
    for (const war of wars) {
      mapTypes.add(war.mapType);

      // Determine active tactic for this war
      const activeTactic = allTactics.find(t => 
        (!t.minTier || t.minTier <= war.warTier) && 
        (!t.maxTier || t.maxTier >= war.warTier)
      );

      // A player can retry with a different champion. Count a participation once per node.
      const participants = new Set<string>();
      for (const fight of war.fights) {
        const shared = fight.attemptCount > 1;
        const assignment = fight.attemptOfId ? 0 : 1;
        const key = shared ? JSON.stringify([fight.attemptOfId ?? fight.id, fight.player?.id]) : '';
        const participation = shared && participants.has(key) ? 0 : 1;
        if (shared) participants.add(key);
        const nonSolos = shared ? participation : fight.death;
        const credit = fightCredit(fight);
        const bg = fight.battlegroup;
        if (!bg || bg < 1 || bg > 3) continue;

        // Keep positive recorded deaths even after a player has been unassigned/deleted.
        if (!fight.player && fight.death <= 0) continue;
        if (fight.node) {
            const category = getNodeCategory(fight.node.nodeNumber);
            if (category === 'boss') deathDistribution.boss += fight.death;
            else if (category === 'mini-boss') deathDistribution.miniBoss += fight.death;
            else deathDistribution.path += fight.death;
        }

        // Collect Deep Dive Stats
        if (fight.defender && fight.node && fight.attacker) {
            placementStats.push({
                nodeNumber: fight.node.nodeNumber,
                defenderId: fight.defender.id,
                defenderName: fight.defender.name,
                defenderClass: fight.defender.class,
                defenderImages: placementImages(fight.defender),
                attackerId: fight.attacker.id,
                attackerName: fight.attacker.name,
                attackerClass: fight.attacker.class,
                attackerImages: placementImages(fight.attacker),
                fights: 1, assignments: assignment, nonSolos: shared ? 1 : fight.death,
                deaths: fight.death
            });
        }
  
        // Player Stats
        if (fight.player) {
          const pid = fight.player.id;
          if (!bgStats[bg][pid]) {
            bgStats[bg][pid] = {
              playerId: pid,
              playerName: fight.player.ingameName,
              avatar: fight.player.avatar,
              fights: 0,
              deaths: 0,
              pathFights: 0,
              pathDeaths: 0,
              miniBossFights: 0,
              miniBossDeaths: 0,
              bossFights: 0,
              bossDeaths: 0,
              battlegroup: bg,
              warStats: [],
              rating: 0,
              ratingPerFight: 0,
              normalizedRating: 0,
              grade: 'C',
              ratingBreakdown: { baseFightScore: 0, soloBonus: 0, totalRating: 0, ratingPerFight: 0 },
            };
          }
          const stats = bgStats[bg][pid];
          stats.fights += participation;
          stats.assignedFights = (stats.assignedFights ?? 0) + assignment;
          stats.fightCredit = (stats.fightCredit ?? 0) + credit;
          stats.nonSolos = (stats.nonSolos ?? 0) + nonSolos;
          if (shared) {
            stats.sharedFights = (stats.sharedFights ?? 0) + participation;
            stats.estimatedFights = (stats.estimatedFights ?? 0) + (fight.contribution == null ? participation : 0);
            stats.cleanups = (stats.cleanups ?? 0) + Number(fight.attemptNumber === fight.attemptCount);
          }
          bgStats[bg][pid].deaths += fight.death;
        
          // Node Category Stats
          if (fight.node) {
              const category = getNodeCategory(fight.node.nodeNumber);
            
              // Player Counts & Deaths
              if (category === 'boss') {
                  bgStats[bg][pid].bossFights += participation;
                  bgStats[bg][pid].bossDeaths += fight.death;
              } else if (category === 'mini-boss') {
                  bgStats[bg][pid].miniBossFights += participation;
                  bgStats[bg][pid].miniBossDeaths += fight.death;
              } else {
                  bgStats[bg][pid].pathFights += participation;
                  bgStats[bg][pid].pathDeaths += fight.death;
              }
          }

          // War Stats Aggregation
          let playerWarStat = bgStats[bg][pid].warStats.find(w => w.warId === war.id);
          if (!playerWarStat) {
              playerWarStat = {
                  warId: war.id,
                  warNumber: war.warNumber || 0,
                  opponent: war.enemyAlliance || 'Unknown',
                  fights: 0,
                  deaths: 0,
                  fightDetails: []
              };
              bgStats[bg][pid].warStats.push(playerWarStat);
          }

          const isAttackerTactic = !!(activeTactic?.attackTag && fight.attacker?.tags?.some(t => t.name === activeTactic.attackTag!.name));
          const isDefenderTactic = !!(activeTactic?.defenseTag && fight.defender?.tags?.some(t => t.name === activeTactic.defenseTag!.name));

          // Rating calculations for this fight
          const difficulties = difficultyByTier.get(war.warTier);
          const nodeNum = fight.node?.nodeNumber ?? 0;
          const nodeDifficulty = difficulties?.nodes.get(nodeNum) ?? 1.0;
          const defenderDifficulty = fight.defenderId ? (difficulties?.defenders.get(fight.defenderId) ?? 1.0) : 1.0;
          const nodeTypeMultiplier = nodeNum > 0 ? getNodeTypeMultiplier(nodeNum) : 1.0;
          const fightScore = calculateFightScore(fight.death, nodeDifficulty, defenderDifficulty, nodeTypeMultiplier, credit);

          bgStats[bg][pid].ratingBreakdown.baseFightScore += fightScore;

          playerWarStat.fights += participation;
          playerWarStat.deaths += fight.death;
          playerWarStat.fightDetails.push({
              defenderName: fight.defender?.name || 'Unknown',
              defenderClass: fight.defender?.class || 'COSMIC',
              defenderImageUrl: getChampionImageUrl(fight.defender?.images as unknown as ChampionImages, '64'),
              attackerName: fight.attacker?.name || 'Unknown',
              attackerClass: fight.attacker?.class || 'COSMIC',
              attackerImageUrl: getChampionImageUrl(fight.attacker?.images as unknown as ChampionImages, '64'),
              nodeNumber: fight.node?.nodeNumber || 0,
              isSolo: isSolo(fight),
              ...(shared && { attempt: attemptLabel(fight), share: creditLabel(fight) }),
              deaths: fight.death,
              videoId: fight.video?.id || null,
              videoIds: fight.videoIds,
              isAttackerTactic,
              isDefenderTactic,
              fightScore,
              nodeDifficulty,
              defenderDifficulty,
              nodeTypeMultiplier,
          });

          bgTotals[bg].fights += assignment;
        }

        // Defender Stats
        if (fight.defender) {
            const defId = fight.defender.id;
            const existing = defenderStats.get(defId) || {
                id: defId,
                name: fight.defender.name,
                class: fight.defender.class,
                images: fight.defender.images as unknown as ChampionImages,
                count: 0,
                deaths: 0,
                fights: 0
            };
            existing.count += assignment;
            existing.fights += assignment;
            existing.nonSolos = (existing.nonSolos ?? 0) + (shared ? assignment : fight.death);
            existing.deaths += fight.death;
            defenderStats.set(defId, existing);
        }

        // Attacker Stats
        if (fight.attacker) {
            const attId = fight.attacker.id;
            const existing = attackerStats.get(attId) || {
                id: attId,
                name: fight.attacker.name,
                class: fight.attacker.class,
                images: fight.attacker.images as unknown as ChampionImages,
                count: 0,
                deaths: 0,
                fights: 0
            };
            existing.count += 1; // Used
            existing.nonSolos = (existing.nonSolos ?? 0) + (shared ? 1 : fight.death);
            existing.fights += 1;
            existing.deaths += fight.death; // Died while attacking
            attackerStats.set(attId, existing);
        }

        // Node Stats
        if (fight.node) {
            const nNum = fight.node.nodeNumber;
            const existing = nodeStats.get(nNum) || {
                nodeNumber: nNum,
                deaths: 0,
                fights: 0
            };
            existing.fights += assignment;
            existing.deaths += fight.death;
            nodeStats.set(nNum, existing);
        }
      }
    }
  
    // Flatten players for Unified Table
    const allPlayers: PlayerStats[] = [];
    [1, 2, 3].forEach(bg => {
      allPlayers.push(...Object.values(bgStats[bg]));
    });

    // Sort Insights
    const topDefenders = Array.from(defenderStats.values())
        .sort((a, b) => b.deaths - a.deaths || b.fights - a.fights);

    const topAttackers = Array.from(attackerStats.values())
        .sort((a, b) => b.count - a.count || a.deaths - b.deaths);

    const hardestNodes = Array.from(nodeStats.values())
        .sort((a, b) => b.deaths - a.deaths || b.fights - a.fights);

    // Global Stats Calculation
    const globalFights = bgTotals[1].fights + bgTotals[2].fights + bgTotals[3].fights;
    const globalDeaths = bgTotals[1].deaths + bgTotals[2].deaths + bgTotals[3].deaths;
    // Existing player performance metrics apply to attributed fights only.
    const soloTotal = allPlayers.reduce((sum, player) => sum + player.fights - (player.nonSolos ?? player.deaths), 0);
    const globalSoloRate = globalFights > 0 ? Math.max(0, soloTotal / globalFights) * 100 : 0;

    // Shared fights earn difficulty credit and death penalties, never a solo bonus or an extra cleanup penalty.
    const eligible = allPlayers.reduce((sum, player) => sum + player.fights - (player.sharedFights ?? 0), 0);
    const avgSoloRate = eligible > 0 ? soloTotal / eligible : 0;
    const perFightMap = new Map<string, number>();
    const totalMap = new Map<string, number>();

    for (const player of allPlayers) {
      if (player.fights === 0) continue;

      const soloEligible = player.fights - (player.sharedFights ?? 0);
      const soloCount = player.fights - (player.nonSolos ?? player.deaths);
      const soloBonus = soloEligible > 0 ? calculateSoloBonus(soloCount / soloEligible, avgSoloRate, soloEligible) : 0;

      player.ratingBreakdown.soloBonus = soloBonus;
      player.ratingBreakdown.totalRating = player.ratingBreakdown.baseFightScore + soloBonus;
      player.ratingBreakdown.ratingPerFight = player.ratingBreakdown.totalRating / player.fights;

      player.rating = player.ratingBreakdown.totalRating;
      player.ratingPerFight = player.ratingBreakdown.ratingPerFight;

      perFightMap.set(player.playerId, player.ratingPerFight);
      totalMap.set(player.playerId, player.rating);
    }

    // Normalize ratings: 70% per-fight quality + 30% total volume
    const normalized = normalizeRatings(perFightMap, totalMap);
    for (const player of allPlayers) {
      const norm = normalized.get(player.playerId);
      if (norm) {
        player.normalizedRating = norm.normalizedRating;
        player.grade = norm.grade;
      }
    }

    // Compute average rating across all players
    const playersWithFights = allPlayers.filter(p => p.fights > 0);
    const averageRating = playersWithFights.length > 0
        ? playersWithFights.reduce((sum, p) => sum + p.ratingPerFight, 0) / playersWithFights.length
        : 0;

    return {
        warDeathSummaries,
        bgStats,
        bgTotals,
        deathDistribution,
        topDefenders,
        topAttackers,
        hardestNodes,
        placementStats,
        totalWars,
        mapTypes,
        allPlayers,
        globalFights,
        globalDeaths,
        globalSoloRate,
        averageRating,
    };
}
