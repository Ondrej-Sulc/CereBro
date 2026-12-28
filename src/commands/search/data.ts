import type { Champion, Prisma } from "@prisma/client";
import type { ChampionWithRelations } from "../../types/search";
import { prisma } from "../../services/prismaService";
import { CHAMPION_EFFECT_INCLUDE, attachChampionEffects, attachChampionSynergies } from "../../services/championEffectService";
import { buildSearchWhereClause } from "./queryBuilder";
import { matchesAbilitySource, matchesProtection, parseSearchCriteria, matchesChampionEffectCriteria, type SearchCriteria } from "./utils";

const include = {
  tags: true, abilities: { include: CHAMPION_EFFECT_INCLUDE }, attacks: { include: { hits: true } },
} as const;

function isClassOnly({ championClass, ...otherCriteria }: SearchCriteria) {
  return !!championClass && Object.values(otherCriteria).every(value => value == null);
}

// Class-only pages display scalar fields. Keep the relation arrays expected by the shared views.
function classOnlyChampion(champion: Champion): Required<ChampionWithRelations> {
  return { ...champion, tags: [], attacks: [], abilities: [], effects: [], gameSynergies: [] };
}

export async function findSearchChampions(criteria: SearchCriteria): Promise<Required<ChampionWithRelations>[]> {
  const query = {
    where: await buildSearchWhereClause(criteria), orderBy: { name: "asc" },
  } satisfies Prisma.ChampionFindManyArgs;
  if (isClassOnly(criteria)) {
    return (await prisma.champion.findMany(query)).map(classOnlyChampion);
  }
  const candidates = await prisma.champion.findMany({ ...query, include });
  return attachChampionSynergies((await attachChampionEffects(candidates)).filter(champion => matchesChampionEffectCriteria(champion.effects, criteria)));
}

export async function findSearchRoster(playerId: string, criteria: SearchCriteria) {
  const query = {
    where: { playerId, champion: await buildSearchWhereClause(criteria) },
    orderBy: [{ stars: "desc" }, { rank: "desc" }, { champion: { name: "asc" } }],
  } satisfies Prisma.RosterFindManyArgs;
  if (isClassOnly(criteria)) {
    const entries = await prisma.roster.findMany({ ...query, include: { champion: true } });
    return entries.map(entry => ({ ...entry, champion: classOnlyChampion(entry.champion) }));
  }
  const candidates = await prisma.roster.findMany({ ...query, include: { champion: { include } } });
  const champions = await attachChampionSynergies(await attachChampionEffects(candidates.map(entry => entry.champion)));
  return candidates.map((entry, index) => ({ ...entry, champion: champions[index] }))
    .filter(entry => matchesChampionEffectCriteria(entry.champion.effects, criteria));
}

export async function getSearchEffectNames(kind: "abilities" | "immunities", search: string, criteria: SearchCriteria): Promise<string[]> {
  const name = { contains: search, mode: "insensitive" as const };
  const links = await prisma.championAbilityLink.findMany({
    where: { champion: { isPlayable: true }, ...(kind === "abilities"
      ? { type: "ABILITY", ability: { name } } as const
      : { OR: [
        { type: "IMMUNITY", ability: { name } },
        ...(criteria.includeResistances !== false ? [{ type: "ABILITY" as const, resistances: { some: { effect: { name } } } }] : []),
      ] }) },
    include: CHAMPION_EFFECT_INCLUDE,
  });
  const [champion] = await attachChampionEffects([{ abilities: links }]);
  const parsed = parseSearchCriteria(criteria);
  return [...new Set(champion.effects.filter(effect => kind === "abilities"
    ? matchesAbilitySource(effect, parsed) : matchesProtection(effect, parsed))
    .map(effect => effect.ability.name).filter(name => name.toLowerCase().includes(search.toLowerCase())))]
    .sort((a, b) => a.localeCompare(b)).slice(0, 25);
}
