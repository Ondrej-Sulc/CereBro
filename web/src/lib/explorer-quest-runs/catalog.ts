import type { Prisma } from "@prisma/client";
import { getObtainableStarLevels } from "../champion-obtainable";
import { getChampionImageUrl } from "../championHelper";
import type { RunChampion } from "./types";

/** Read the public catalog separately. Never issue an unscoped roster query. */
export async function getRunChampions(
  db: Pick<Prisma.TransactionClient, "champion" | "roster">,
  profileId: string | null,
  ids?: number[],
): Promise<RunChampion[]> {
  if (!ids?.length && ids !== undefined) return [];
  const [champions, owned] = await Promise.all([
    db.champion.findMany({
      where: { isPlayable: true, ...(ids && { id: { in: ids } }) },
      select: {
        id: true, gameId: true, name: true, slug: true, class: true, images: true, obtainable: true,
        tags: { select: { id: true, name: true }, orderBy: { id: "asc" } },
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    profileId
      ? db.roster.findMany({
          where: { playerId: profileId, ...(ids && { championId: { in: ids } }) },
          select: { championId: true, stars: true, rank: true, isAwakened: true },
          orderBy: [{ stars: "desc" }, { rank: "desc" }],
        })
      : [],
  ]);
  const roster = new Map<number, RunChampion["owned"]>();
  for (const { championId, stars, rank, isAwakened } of owned) {
    const copies = roster.get(championId) ?? [];
    copies.push({ stars, rank, isAwakened });
    roster.set(championId, copies);
  }
  return champions.map(champion => {
    const image = getChampionImageUrl(champion.images, "128");
    return {
      id: champion.id,
      gameId: champion.gameId,
      name: champion.name,
      slug: champion.slug,
      class: champion.class,
      imageUrl: /^(?:https:\/\/|\/(?!\/))/.test(image) ? image : null,
      tags: champion.tags.map(tag => tag.name),
      tagRefs: champion.tags,
      obtainable: getObtainableStarLevels(champion),
      owned: roster.get(champion.id) ?? [],
    };
  });
}
