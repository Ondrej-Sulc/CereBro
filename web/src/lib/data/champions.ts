import { prisma } from "@/lib/prisma";
import { clearCache, getFromCache } from "@/lib/cache";
import { Champion } from "@/types/champion";
import type { ProfileRosterEntry } from "@/app/profile/roster/types";
import { attachResistances, getResistanceIndex } from "./champion-resistances";
import { withChampionAscensionEligibility } from "../champion-ascension-payload";

// Cache for 1 hour
const CACHE_TTL = 3600;
const CATALOG_KEY = "all-champions-full-total-v8";

const ABILITY_SELECT = {
  id: true,
  type: true,
  source: true,
  effectForm: true,
  effectDirection: true,
  ability: {
    select: {
      id: true,
      name: true,
      iconUrl: true,
      gameGlossaryTermId: true,
      description: true,
      gameGlossaryTerm: { select: { raw: true } },
      categories: { select: { name: true } },
    },
  },
  synergyChampions: {
    select: {
      champion: { select: { name: true, images: true, class: true } },
    },
  },
} as const;

export function getCachedChampionOptions() {
  return getFromCache("all-champions-options-v1", CACHE_TTL, () => prisma.champion.findMany({
    where: { isPlayable: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, class: true, images: true },
  }));
}

export function getCachedChampions() {
  return loadChampions(true);
}

export function getCachedAllChampions(refresh = false) {
  if (refresh) clearCache(CATALOG_KEY);
  return loadChampions(false);
}

async function loadChampions(playableOnly: boolean) {
  const cached = getFromCache(CATALOG_KEY, CACHE_TTL, async () => {
    const champions = await prisma.champion.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        gameId: true,
        name: true,
        slug: true,
        images: true,
        class: true,
        shortName: true,
        releaseDate: true,
        obtainable: true,
        discordEmoji: true,
        fullAbilities: true,
        isPlayable: true,
        createdAt: true,
        updatedAt: true,
        abilities: { select: ABILITY_SELECT },
        tags: { select: { id: true, name: true } },
      },
    });
    // Prisma expands the same ability and partner for each link. Shared
    // references let React serialize each definition once per response.
    type Link = (typeof champions)[number]["abilities"][number];
    const abilities = new Map<number, Link["ability"]>();
    const partners = new Map<string, Link["synergyChampions"][number]>();
    for (const champion of champions) {
      for (const link of champion.abilities) {
        const ability = abilities.get(link.ability.id);
        if (ability) link.ability = ability;
        else abilities.set(link.ability.id, link.ability);
        link.synergyChampions = link.synergyChampions.map(partner => {
          // Champion.name is unique in the database.
          const existing = partners.get(partner.champion.name);
          if (existing) return existing;
          partners.set(partner.champion.name, partner);
          return partner;
        });
      }
    }
    return champions.map(withChampionAscensionEligibility);
  });
  const [champions, resistanceIndex] = await Promise.all([cached, getResistanceIndex()]);
  const rows = playableOnly ? champions.filter(champion => champion.isPlayable) : champions;
  return rows.map(champion => ({
    ...champion,
    abilities: attachResistances(champion.abilities, resistanceIndex),
  })) as unknown as (Champion & ProfileRosterEntry["champion"])[];
}
