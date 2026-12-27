import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import logger from "@/lib/logger";
import { getFromCache } from '@/lib/cache';
import { getUserPlayerWithAlliance } from '@/lib/auth-helpers';
import { withRouteContext } from "@/lib/with-request-context";
import { readMasteryRequirements } from "@/lib/masteries/war";
import { getFightRecordings, canViewFightRecording } from '@cerebro/core/domain/war-recordings';

// Polls need portraits and tactics, not the catalog's ability and resistance trees.
// Only this public lookup is shared. Fight and recording access is checked on every GET.
function getFightChampionMap() {
  return getFromCache('all-champions-fights-v1', 3600, async () => {
    const champions = await prisma.champion.findMany({
      where: { isPlayable: true },
      select: {
        id: true, name: true, images: true, class: true,
        tags: { orderBy: { id: 'asc' }, select: { id: true, name: true } },
      },
    });
    return new Map(champions.map(champion => [champion.id, champion]));
  });
}

export const GET = withRouteContext(async (request) => {
  const player = await getUserPlayerWithAlliance();

  if (!player) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const warId = searchParams.get('warId');
  const battlegroup = searchParams.get('battlegroup');

  if (!warId || !battlegroup) {
    return NextResponse.json({ message: 'Missing warId or battlegroup' }, { status: 400 });
  }

  // Validate battlegroup is a number
  const bgNum = parseInt(battlegroup, 10);
  if (isNaN(bgNum) || bgNum < 1 || bgNum > 3) {
    return NextResponse.json({ message: 'Invalid battlegroup' }, { status: 400 });
  }

  try {
    if (!player.isBotAdmin && !player.allianceId) {
      return NextResponse.json({ message: 'You must be in an Alliance to access this resource.' }, { status: 403 });
    }

    const war = await prisma.war.findUnique({
        where: { id: warId },
        select: { allianceId: true },
    });

    if (!war || (!player.isBotAdmin && war.allianceId !== player.allianceId)) {
        return NextResponse.json({ message: 'War not found or not part of your alliance.' }, { status: 404 });
    }

    const fights = await prisma.warFight.findMany({
      where: {
        warId: warId,
        battlegroup: bgNum,
      },
      // Avoid changing the validator when only the database scan order changes.
      orderBy: [{ nodeId: 'asc' }, { id: 'asc' }],
      include: {
        video: true,
        recordings: { include: { video: true } },
        node: {
            select: {
                nodeNumber: true
            }
        }, // Only fetch nodeNumber, client handles static data
        player: { select: { id: true, ingameName: true, avatar: true } }, // Include player details
        prefightChampions: {
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { 
                id: true, // This is the WarFightPrefight ID
                championId: true,
                player: { select: { id: true, ingameName: true, avatar: true } }
            } 
        },
      },
    });

    const championMap = await getFightChampionMap();

    // Map the result to match the interface
    const mappedFights = fights.map(f => {
        const { video, recordings, ...fight } = f;
        const videos = getFightRecordings({ video, recordings }).filter(item => canViewFightRecording(item, war.allianceId, player));
        const attacker = f.attackerId ? championMap.get(f.attackerId) : null;
        const defender = f.defenderId ? championMap.get(f.defenderId) : null;

        return {
            ...fight,
            masteryRequirements: readMasteryRequirements(f.masteryRequirements),
            videoId: videos[0]?.id || null,
            videoIds: videos.map(video => video.id),
            type: "attack",
            attacker: attacker ?? null,
            defender: defender ?? null,
            prefightChampions: f.prefightChampions.map(pf => {
                const champ = championMap.get(pf.championId);
                return {
                    id: pf.championId,
                    name: champ?.name,
                    images: champ?.images,
                    fightPrefightId: pf.id,
                    player: pf.player
                }
            })
        };
    });

    // Validate the actual viewer-filtered representation, including linked videos,
    // prefights and player metadata. No war snapshot is stored in a shared cache.
    const byAssignment = new Map<string, typeof mappedFights>();
    for (const fight of mappedFights) {
      if (!fight.attemptOfId) continue;
      const group = byAssignment.get(fight.attemptOfId) ?? [];
      group.push(fight);
      byAssignment.set(fight.attemptOfId, group);
    }
    const body = JSON.stringify(mappedFights.filter(f => !f.attemptOfId).map(f => {
      const attempts = byAssignment.get(f.id);
      return attempts ? { ...f, attempts: attempts.sort((a, b) => a.attemptNumber - b.attemptNumber) } : f;
    }));
    const tag = `"${createHash('sha256').update(body).digest('base64url')}"`;
    const headers = { 'Cache-Control': 'private, no-store', ETag: `W/${tag}` };
    const validators = request.headers.get('if-none-match')?.split(',') ?? [];
    if (validators.some(value => value.trim() === '*' || value.trim().replace(/^W\//, '') === tag)) {
      return new NextResponse(null, { status: 304, headers });
    }
    return new NextResponse(body, { headers: { ...headers, 'Content-Type': 'application/json' } });
  } catch (error) {
    logger.error({ error }, "Error fetching war fights");
    return NextResponse.json({ message: 'Internal server error' }, { status: 500 });
  }
});

