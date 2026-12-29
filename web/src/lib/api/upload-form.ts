import { prisma } from "@/lib/prisma";
import { getFromCache } from "@/lib/cache";
import { getChampionImageUrl, isChampionImages } from "@/lib/championHelper";
import { add } from "date-fns";
import crypto from "node:crypto";

export const uploadPlayerSelect = {
  id: true, allianceId: true, ingameName: true, battlegroup: true,
  alliance: { select: { canUploadFiles: true } },
} as const;

async function loadUploadChampions(scope: "playable" | "all") {
  const champions = await prisma.champion.findMany({
    where: scope === "playable" ? { isPlayable: true } : undefined,
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      class: true,
      images: true,
      abilities: {
        where: { ability: { name: "Pre-Fight Ability" } },
        select: { ability: { select: { name: true } } },
      },
    },
  });

  // Resolve portrait fallbacks before dropping the other artwork variants.
  return champions.map(({ images, ...champion }) => ({
    ...champion,
    images: isChampionImages(images) ? {
      p_64: getChampionImageUrl(images, "64"),
      p_128: getChampionImageUrl(images, "128"),
    } : {},
  }));
}

export function getPlayableUploadChampions() {
  return getFromCache("all-champions-upload-v1", 3600, () => loadUploadChampions("playable"));
}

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
    loadUploadChampions("all"),
    prisma.warNode.findMany({
      orderBy: { nodeNumber: 'asc' },
    }),
    user.allianceId
      ? prisma.player.findMany({
          where: { allianceId: user.allianceId },
          orderBy: { ingameName: 'asc' },
          select: uploadPlayerSelect,
        })
      : prisma.player.findMany({ where: { id: user.id }, select: uploadPlayerSelect }),
  ]);

  return { champions, nodes, players: alliancePlayers, token: uploadToken.token };
}
