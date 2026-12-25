import { normalizeRosterAscensionState } from "@cerebro/core/domain/roster-ascension-state";
import { withChampionAscensionLimits } from "@/lib/champion-ascension-payload";
import { prisma } from "@/lib/prisma";
import { rosterKitOptions } from "@/lib/roster-kit-options";
import { getCachedAllChampions } from "./champions";

type RosterPlayer = { id: string; canManageAttackReservations: boolean };

// Only champion definitions are shared. Always read ownership and reservations
// for the authorized player on this request.
export async function loadRosterEntries(player?: RosterPlayer) {
  const [entries, catalog] = await Promise.all([
    player
      ? prisma.roster.findMany({
          where: { playerId: player.id },
          orderBy: [{ stars: "desc" }, { rank: "desc" }],
        })
      : [],
    getCachedAllChampions(),
  ]);

  // A new champion can be added to a roster before the catalog TTL expires.
  const ids = new Set(catalog.map(c => c.id));
  const champions = entries.some(entry => !ids.has(entry.championId))
    ? await getCachedAllChampions(true)
    : catalog;
  // The roster only uses structured ability links. Share each champion object
  // across all rarities and the catalog so React can send it once.
  const allChampions = champions.map(c => withChampionAscensionLimits({ ...c, fullAbilities: null }));
  const byId = new Map(allChampions.map(c => [c.id, c]));
  const roster = entries.map(entry => {
    const champion = byId.get(entry.championId);
    if (!champion) throw new Error(`Missing champion ${entry.championId} in roster catalog`);
    return {
      ...entry,
      ...normalizeRosterAscensionState(entry),
      reservedForAttack: player?.canManageAttackReservations ? entry.reservedForAttack : false,
      champion,
    };
  });
  return { roster, allChampions };
}

export async function loadRosterCollection(player?: RosterPlayer) {
  const [{ roster, allChampions }, tags, abilityCategories] = await Promise.all([
    loadRosterEntries(player),
    prisma.tag.findMany({ orderBy: { name: "asc" } }),
    prisma.abilityCategory.findMany({ orderBy: { name: "asc" } }),
  ]);
  const options = rosterKitOptions(allChampions.flatMap(c => c.abilities));
  return { roster, allChampions, tags, abilityCategories, ...options };
}
