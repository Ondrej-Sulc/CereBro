import { getFightRecordings, canViewFightRecording } from '@cerebro/core/domain/war-recordings';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import logger from "@/lib/logger";
import { uploadFormData } from "@/lib/api/upload-form";
import { withRouteContext } from "@/lib/with-request-context";
import { recordingKey } from "@/lib/youtube";

export const GET = withRouteContext(async (
  request: NextRequest,
  context: { params: Promise<{ token: string }> }
) => {
  const resolvedParams = await context.params;
  const { token } = resolvedParams;

  if (!token) {
    return NextResponse.json({ error: 'Missing session token' }, { status: 400 });
  }

  try {
    // 1. Find and validate the session
    const session = await prisma.uploadSession.findUnique({
      where: { token },
    });

    if (!session || session.expiresAt < new Date()) {
      if (session) {
        await prisma.uploadSession.delete({ where: { token } });
      }
      return NextResponse.json({ error: 'Session not found or expired' }, { status: 404 });
    }

    // 2. Fetch all WarFight details for the session
    const warFights = await prisma.warFight.findMany({
      where: { id: { in: session.fightIds } },
      include: {
        war: true,
        video: true,
        recordings: { include: { video: true } },
        player: {
          include: { alliance: true }
        },
        attacker: true,
        defender: true,
        node: true,
        prefightChampions: {
            include: { champion: true }
        },
      },
    });

    if (warFights.length === 0) {
      return NextResponse.json({ error: 'No fights found for this session' }, { status: 404 });
    }

    // Transform to match frontend expectation (prefightChampions as Champion[])
    const formattedFights = warFights.map(fight => {
      const { video, recordings, ...details } = fight;
      const visible = getFightRecordings({ video, recordings }).filter(video => canViewFightRecording(video, fight.war.allianceId, fight.player));
      return {
        ...details,
        videoId: visible[0]?.id || null,
        existingRecordings: visible.map(video => ({ id: video.id, description: video.description, key: video.url ? recordingKey(video.url) : null })),
        prefightChampions: fight.prefightChampions.map(pf => pf.champion),
      };
    });

    // 3. All fights belong to the same player; get the user from the first one.
    const user = warFights[0].player;
    if (!user) {
      return NextResponse.json({ error: 'Player not found for these fights' }, { status: 404 });
    }

    return NextResponse.json({ fights: formattedFights, user, ...await uploadFormData(user) });
  } catch (error: unknown) {
    const err = error as Error;
    logger.error({ error: err }, 'Error fetching upload session');
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
});

