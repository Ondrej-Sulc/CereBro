'use server';

import { attemptLabel, creditLabel, isSolo } from '@cerebro/core/domain/war-attempts';
import { getFightRecordings, canViewFightRecording } from '@cerebro/core/domain/war-recordings';
import { getUserPlayerWithAlliance } from '@/lib/auth-helpers';
import { getChampionImageUrlOrPlaceholder } from '@/lib/championHelper';

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { ChampionImages } from "@/types/champion";
import { ChampionClass, Prisma, WarMapType } from "@prisma/client";
import { withActionContext } from "@/lib/with-request-context";

export type HistoricalFightStat = {
  attackerId: number;
  attackerName: string;
  attackerImages: ChampionImages;
  solos: number;
  deaths: number;
  totalFights: number;
  videoCount: number;
  sampleVideoUrl?: string;
  sampleVideoInternalId?: string;
  prefightChampions?: { name: string; images: ChampionImages }[];
  players: {
    name: string;
    avatar: string | null;
    battlegroup: number | null;
    death: number;
    attempt?: string;
    videoId?: string;
    videoIds?: string[];
    prefightChampions: { name: string; images: ChampionImages }[];
  }[];
};

export type HistoricalNodeDefenseStat = {
  defenderId: number;
  defenderName: string;
  defenderClass: ChampionClass;
  defenderImages: ChampionImages;
  fights: number;
  deaths: number;
};

interface RawStatRow {
    nodeNumber: number;
    defenderId: number;
    attackerId: number;
    totalFights: bigint;
    totalDeaths: bigint;
    solos: bigint;
    videoCount: bigint;
    sampleVideoUrl: string | null;
    sampleVideoInternalId: string | null;
    sampleFightId: string | null;
}

type CounterRequest = { nodeNumber: number; defenderId: number };
type CounterOptions = {
  minSeason?: number;
  maxTier?: number;
  minTier?: number;
  seasons?: number[];
  allianceId?: string;
  mapType?: WarMapType;
};

export type MapHistoricalCounter = Pick<HistoricalFightStat,
  'attackerId' | 'solos' | 'deaths' | 'sampleVideoUrl' | 'sampleVideoInternalId'
> & { attackerImageUrl: string };

export const getBatchHistoricalCounters = withActionContext('getBatchHistoricalCounters', async (
  requests: CounterRequest[], options: CounterOptions = {}
) => loadHistoricalCounters(requests, options, { includePrefights: true }));

export const getMapHistoricalCounters = withActionContext('getMapHistoricalCounters', async (
  requests: CounterRequest[], options: CounterOptions = {}
): Promise<Record<number, MapHistoricalCounter[]>> => {
  const ranked = await loadHistoricalCounters(requests, options, { includePrefights: false });
  const result: Record<number, MapHistoricalCounter[]> = {};
  for (const [node, counters] of Object.entries(ranked)) {
    result[Number(node)] = counters.slice(0, 3).map(stat => ({
      attackerId: stat.attackerId,
      attackerImageUrl: getChampionImageUrlOrPlaceholder(stat.attackerImages, '64'),
      solos: stat.solos,
      deaths: stat.deaths,
      sampleVideoUrl: stat.sampleVideoUrl,
      sampleVideoInternalId: stat.sampleVideoInternalId,
    }));
  }
  return result;
});

async function loadHistoricalCounters(
  requests: CounterRequest[], options: CounterOptions, { includePrefights }: { includePrefights: boolean }
): Promise<Record<number, HistoricalFightStat[]>> {
  const session = await auth();
  if (!session?.user?.id || requests.length === 0) return {};

  const { minSeason, maxTier, minTier, seasons, allianceId, mapType } = options;
  const viewer = await getUserPlayerWithAlliance();

  // Create tuple list for the IN clause: ((1, 101), (2, 202), ...)
  const valueTuples = Prisma.join(
    requests.map((r) => Prisma.sql`(${r.nodeNumber}, ${r.defenderId})`)
  );

  const rawStats = await prisma.$queryRaw<RawStatRow[]>`
    SELECT 
      "wn"."nodeNumber",
      "wf"."defenderId",
      "wf"."attackerId",
      COUNT(*) as "totalFights",
      SUM("wf"."death") as "totalDeaths",
      COUNT(CASE WHEN "wf"."death" = 0 AND "wf"."attemptCount" = 1 THEN 1 END) as "solos",
      SUM("recorded"."videoCount")::bigint as "videoCount",
      (array_agg("recorded"."sampleVideoUrl" ORDER BY "wf"."createdAt", "wf"."id") FILTER (WHERE "recorded"."sampleVideoInternalId" IS NOT NULL))[1] as "sampleVideoUrl",
      (array_agg("recorded"."sampleVideoInternalId" ORDER BY "wf"."createdAt", "wf"."id") FILTER (WHERE "recorded"."sampleVideoInternalId" IS NOT NULL))[1] as "sampleVideoInternalId",
      (array_agg("wf"."id" ORDER BY "wf"."createdAt", "wf"."id") FILTER (WHERE "recorded"."sampleVideoInternalId" IS NOT NULL))[1] as "sampleFightId"
    FROM "WarFight" "wf"
    JOIN "War" "w" ON "wf"."warId" = "w"."id"
    JOIN "WarNode" "wn" ON "wf"."nodeId" = "wn"."id"
    LEFT JOIN LATERAL (
      SELECT COUNT(*) as "videoCount",
        (array_agg("v"."url" ORDER BY "r"."position", "v"."id"))[1] as "sampleVideoUrl",
        (array_agg("v"."id" ORDER BY "r"."position", "v"."id"))[1] as "sampleVideoInternalId"
      FROM "WarFightVideo" "r" JOIN "WarVideo" "v" ON "v"."id" = "r"."videoId"
      WHERE "r"."fightId" = "wf"."id"
        AND "v"."status" = 'PUBLISHED'
        AND ("v"."visibility" = 'public' OR ("v"."visibility" = 'alliance' AND "w"."allianceId" = ${viewer?.allianceId || ''}))
    ) "recorded" ON TRUE

    WHERE 
      ("wn"."nodeNumber", "wf"."defenderId") IN (${valueTuples})
      AND "wf"."attackerId" IS NOT NULL
      AND "w"."status" = 'FINISHED'
      ${minSeason ? Prisma.sql`AND "w"."season" >= ${minSeason}` : Prisma.empty}
      ${maxTier ? Prisma.sql`AND "w"."warTier" <= ${maxTier}` : Prisma.empty}
      ${minTier ? Prisma.sql`AND "w"."warTier" >= ${minTier}` : Prisma.empty}
      ${seasons && seasons.length > 0 ? Prisma.sql`AND "w"."season" IN (${Prisma.join(seasons)})` : Prisma.empty}
      ${allianceId ? Prisma.sql`AND "w"."allianceId" = ${allianceId}` : Prisma.empty}
      ${mapType ? Prisma.sql`AND "w"."mapType" = ${mapType}::"WarMapType"` : Prisma.empty}
    GROUP BY "wn"."nodeNumber", "wf"."defenderId", "wf"."attackerId", "wf"."nodeId"
  `;

  // Fetch prefight champions for all sample fights found
  const fightPrefights = includePrefights ? await prisma.warFight.findMany({
    where: { id: { in: rawStats.map(r => r.sampleFightId).filter((id): id is string => !!id) } },
    select: {
      id: true,
      prefightChampions: {
        select: { 
            champion: { select: { name: true, images: true } }
        }
      }
    }
  }) : [];
  const prefightMap = new Map(fightPrefights.map(f => [
      f.id, 
      f.prefightChampions.map(p => p.champion as unknown as { name: string; images: ChampionImages })
  ]));

  // Fetch all attackers involved
  const rawAttackerIds = [...new Set(rawStats.map((r) => r.attackerId))]; // dedupe
  const rawAttackers = await prisma.champion.findMany({
    where: { id: { in: rawAttackerIds } },
    select: { id: true, name: true, images: true }
  });
  const rawAttackerMap = new Map(rawAttackers.map(a => [a.id, a]));

  // Group results by nodeNumber
  const resultsByNode: Record<number, HistoricalFightStat[]> = {};

  for (const row of rawStats) {
      const attacker = rawAttackerMap.get(row.attackerId);
      if (!attacker) continue;

      const prefights = row.sampleFightId ? prefightMap.get(row.sampleFightId) : [];
      const nodeNum = row.nodeNumber;

      if (!resultsByNode[nodeNum]) {
          resultsByNode[nodeNum] = [];
      }

      resultsByNode[nodeNum].push({
          attackerId: attacker.id,
          attackerName: attacker.name,
          attackerImages: attacker.images as unknown as ChampionImages,
          solos: Number(row.solos),
          deaths: Number(row.totalDeaths),
          totalFights: Number(row.totalFights),
          videoCount: Number(row.videoCount),
          sampleVideoUrl: row.sampleVideoUrl || undefined,
          sampleVideoInternalId: row.sampleVideoInternalId || undefined,
          prefightChampions: prefights || [],
          players: [],
      });
  }

  // Sort each node's list
  for (const key in resultsByNode) {
      resultsByNode[key].sort((a, b) => {
          if (b.solos !== a.solos) return b.solos - a.solos;
          return a.deaths - b.deaths;
      });
  }

  return resultsByNode;
}

export const getHistoricalNodeDefenseStats = withActionContext('getHistoricalNodeDefenseStats', async (
  nodeNumber: number,
  options: {
      minSeason?: number;
      maxTier?: number;
      minTier?: number;
      seasons?: number[];
      allianceId?: string;
      mapType?: WarMapType;
  } = {}
): Promise<HistoricalNodeDefenseStat[]> => {
  const session = await auth();
  if (!session?.user?.id) return [];

  const { minSeason, maxTier, minTier, seasons, allianceId, mapType } = options;

  const fights = await prisma.warFight.findMany({
    where: {
      node: { nodeNumber },
      defenderId: { not: null },
      attackerId: { not: null },
      war: {
        AND: [
          { status: 'FINISHED' },
          minSeason ? { season: { gte: minSeason } } : {},
          maxTier ? { warTier: { lte: maxTier } } : {},
          minTier ? { warTier: { gte: minTier } } : {},
          seasons && seasons.length > 0 ? { season: { in: seasons } } : {},
          allianceId ? { allianceId } : {},
          mapType ? { mapType } : {},
        ]
      }
    },
    select: {
      death: true, attemptOfId: true,
      defender: { select: { id: true, name: true, class: true, images: true } },
    },
  });

  const statsMap = new Map<number, HistoricalNodeDefenseStat>();

  for (const fight of fights) {
    if (!fight.defender) continue;

    const existing = statsMap.get(fight.defender.id) ?? {
      defenderId: fight.defender.id,
      defenderName: fight.defender.name,
      defenderClass: fight.defender.class,
      defenderImages: fight.defender.images as unknown as ChampionImages,
      fights: 0,
      deaths: 0,
    };

    if (!fight.attemptOfId) existing.fights += 1;
    existing.deaths += fight.death;
    statsMap.set(fight.defender.id, existing);
  }

  return Array.from(statsMap.values()).sort((a, b) => b.deaths - a.deaths || b.fights - a.fights);
});

export const getHistoricalCounters = withActionContext('getHistoricalCounters', async (
  nodeNumber: number,
  defenderId: number,
  options: {
      minSeason?: number;
      maxTier?: number;
      minTier?: number;
      seasons?: number[];
      allianceId?: string;
      mapType?: WarMapType;
  } = {}
): Promise<HistoricalFightStat[]> => {
  const session = await auth();
  if (!session?.user?.id) return [];

  const { minSeason, maxTier, minTier, seasons, allianceId, mapType } = options;
  const viewer = await getUserPlayerWithAlliance();

  // 1. Fetch detailed fight records
  const fights = await prisma.warFight.findMany({
    where: {
      node: { nodeNumber },
      defenderId,
      attackerId: { not: null },
      war: {
        AND: [
          { status: 'FINISHED' },
          minSeason ? { season: { gte: minSeason } } : {},
          maxTier ? { warTier: { lte: maxTier } } : {},
          minTier ? { warTier: { gte: minTier } } : {},
          seasons && seasons.length > 0 ? { season: { in: seasons } } : {},
          allianceId ? { allianceId } : {},
          mapType ? { mapType } : {},
        ]
      }
    },
    include: {
      attacker: { select: { id: true, name: true, images: true } },
      player: { select: { ingameName: true, avatar: true } },
      video: true,
      recordings: { include: { video: true } },
      war: { select: { allianceId: true } },
      prefightChampions: { 
          select: { 
              champion: { select: { name: true, images: true } } 
          } 
      }
    },
    orderBy: { createdAt: 'desc' }
  });

  // 2. Aggregate by Attacker
  const statsMap = new Map<number, HistoricalFightStat>();

  for (const fight of fights) {
    if (!fight.attacker) continue;

    const attackerId = fight.attacker.id;
    const prefights = fight.prefightChampions.map(p => p.champion);
    
    if (!statsMap.has(attackerId)) {
      statsMap.set(attackerId, {
        attackerId,
        attackerName: fight.attacker.name,
        attackerImages: fight.attacker.images as unknown as ChampionImages,
        solos: 0,
        deaths: 0,
        totalFights: 0,
        videoCount: 0,
        sampleVideoUrl: undefined,
        sampleVideoInternalId: undefined,
        prefightChampions: [],
        players: []
      });
    }

    const stat = statsMap.get(attackerId)!;
    stat.totalFights++;
    stat.deaths += fight.death;
    if (isSolo(fight)) stat.solos++;
    const videos = getFightRecordings(fight).filter(video => canViewFightRecording(video, fight.war.allianceId, viewer));
    if (videos.length) {
        stat.videoCount += videos.length;
        // Keep the first video found as sample
        if (!stat.sampleVideoUrl && !stat.sampleVideoInternalId) {
            stat.sampleVideoUrl = videos[0].url || undefined;
            stat.sampleVideoInternalId = videos[0].id;
            stat.prefightChampions = prefights.map(p => ({ name: p.name, images: p.images as unknown as ChampionImages }));
        }
    } else if (stat.prefightChampions!.length === 0 && prefights.length > 0) {
        // If no video yet, still capture prefights from a non-video fight if available
        stat.prefightChampions = prefights.map(p => ({ name: p.name, images: p.images as unknown as ChampionImages }));
    }

    // Add to player list
    if (fight.player) {
      stat.players.push({
        name: fight.player.ingameName,
        avatar: fight.player.avatar,
        battlegroup: fight.battlegroup,
        death: fight.death,
        ...(fight.attemptCount > 1 && { attempt: attemptLabel(fight) + " · " + creditLabel(fight) }),
        videoId: videos[0]?.id,
        videoIds: videos.map(video => video.id),
        prefightChampions: prefights.map(p => ({ name: p.name, images: p.images as unknown as ChampionImages }))
      });
    }
  }

  // 3. Convert to array and sort
  return Array.from(statsMap.values()).sort((a, b) => {
      if (b.solos !== a.solos) return b.solos - a.solos;
      return a.deaths - b.deaths;
  });
});

