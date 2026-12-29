import { getFightRecordings, canViewFightRecording } from '@cerebro/core/domain/war-recordings';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import logger from "@/lib/logger";
import { uploadFormData } from "@/lib/api/upload-form";
import { withRouteContext } from "@/lib/with-request-context";
import { recordingKey } from "@/lib/youtube";

const video = { select: { id: true, url: true, description: true, status: true, visibility: true, submittedById: true } } as const;

export const GET = withRouteContext(async (
  _request: NextRequest,
  context: { params: Promise<{ token: string }> }
) => {
  const { token } = await context.params;
  if (!token) return NextResponse.json({ error: 'Missing session token' }, { status: 400 });

  try {
    const session = await prisma.uploadSession.findUnique({
      where: { token },
      select: { id: true, expiresAt: true, playerId: true, fightIds: true },
    });
    const now = new Date();
    if (!session?.playerId || session.expiresAt <= now) {
      if (session) {
        await prisma.uploadSession.deleteMany({ where: { id: session.id, expiresAt: { lte: now } } });
      }
      return NextResponse.json({ error: 'Session not found or expired' }, { status: 404 });
    }

    const warFights = await prisma.warFight.findMany({
      where: { id: { in: session.fightIds }, playerId: session.playerId },
      select: {
        id: true, battlegroup: true, nodeId: true, attackerId: true, defenderId: true, death: true,
        attemptNumber: true, attemptCount: true, contribution: true, attemptRevision: true,
        war: { select: { allianceId: true, season: true, warNumber: true, warTier: true, mapType: true } },
        player: { select: { id: true, allianceId: true } },
        prefightChampions: { select: { championId: true } },
        video, recordings: { select: { position: true, video } },
      },
    });

    const user = warFights[0]?.player;
    if (!user || warFights.length !== session.fightIds.length ||
        warFights.some(f => f.player?.id !== session.playerId)) {
      return NextResponse.json({ error: 'Assignments changed. Request a new upload link.' }, { status: 409 });
    }

    const fights = warFights.map(({ video, recordings, prefightChampions, war, ...details }) => ({
      ...details,
      player: { id: user.id },
      war: { season: war.season, warNumber: war.warNumber, warTier: war.warTier, mapType: war.mapType },
      existingRecordings: getFightRecordings({ video, recordings })
        .filter(v => canViewFightRecording(v, war.allianceId, user))
        .map(({ id, description, url }) => ({ id, description, key: url ? recordingKey(url) : null })),
      prefightChampions: prefightChampions.map(pf => ({ id: pf.championId })),
    }));

    return NextResponse.json({ fights, user, ...await uploadFormData(user) }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    logger.error('Error fetching upload session');
    return NextResponse.json({ error: 'Failed to fetch upload session' }, { status: 500 });
  }
}, { routePath: "/api/upload-session/[token]" });
