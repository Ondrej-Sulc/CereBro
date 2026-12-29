'use server'

import { prisma } from "@/lib/prisma";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import crypto from 'crypto';
import { add } from 'date-fns';
import { withActionContext } from "@/lib/with-request-context";

export const createUploadSession = withActionContext('createUploadSession', async (fightId: string) => {
  const currentUser = await getUserPlayerWithAlliance();
  if (!currentUser) throw new Error("Unauthorized");

  const fight = await prisma.warFight.findUnique({
      where: { id: fightId },
      select: { playerId: true, war: { select: { allianceId: true } } }
  });
  if (!fight) throw new Error("Fight not found");

  if (!fight.playerId) throw new Error("Fight has no assigned player");
  const isOwner = fight.playerId === currentUser.id;
  const isOfficer = currentUser.isOfficer && currentUser.allianceId === fight.war.allianceId;
  if (!isOwner && !isOfficer && !currentUser.isBotAdmin) {
      throw new Error("Permission denied");
  }

  const token = crypto.randomBytes(32).toString('hex');
  await prisma.uploadSession.create({
      data: {
          token,
          playerId: fight.playerId,
          fightIds: [fightId],
          expiresAt: add(new Date(), { hours: 1 }),
      }
  });

  return `/war-videos/upload?session_token=${token}`;
});
