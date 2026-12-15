import { prisma } from "@/lib/prisma";
import { add } from "date-fns";
import crypto from "node:crypto";

// Both Discord sessions and signed-in My War uploads use the same form and token lifetime.
export async function uploadFormData(user: { id: string; allianceId: string | null }) {
  const uploadTokenValue = crypto.randomBytes(32).toString('hex');
  const expiresAt = add(new Date(), { minutes: 30 }); // Give enough time to fill the form
  const uploadToken = await prisma.uploadToken.create({
    data: {
      token: uploadTokenValue,
      playerId: user.id,
      expiresAt: expiresAt,
    },
  });

  const [champions, nodes, alliancePlayers] = await Promise.all([
    prisma.champion.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        class: true,
        images: true,
        abilities: {
          select: {
            ability: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    }),
    prisma.warNode.findMany({
      orderBy: { nodeNumber: 'asc' },
    }),
    user.allianceId
      ? prisma.player.findMany({
          where: { allianceId: user.allianceId },
          orderBy: { ingameName: 'asc' },
          select: { id: true, ingameName: true, battlegroup: true, alliance: { select: { canUploadFiles: true } } },
        })
      : Promise.resolve([user]), // If user has no alliance, only return the user
  ]);

  return { champions, nodes, players: alliancePlayers, token: uploadToken.token };
}
