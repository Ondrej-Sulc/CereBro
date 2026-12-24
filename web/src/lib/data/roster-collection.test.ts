import { beforeEach, expect, it, vi } from "vitest";
import { clearCache } from "@/lib/cache";
import { loadRosterCollection } from "./roster-collection";

const db = vi.hoisted(() => ({ champions: vi.fn(), roster: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    champion: { findMany: db.champions },
    roster: { findMany: db.roster },
    championAbilityResistance: { findMany: async () => [] },
    tag: { findMany: async () => [] },
    abilityCategory: { findMany: async () => [] },
  },
}));

function champion(id: number) {
  return {
    id, gameId: "hulk", isPlayable: true, tags: [], fullAbilities: { text: "Unused long description" },
    abilities: [{
      id: 1, type: "ABILITY", source: "SP1", synergyChampions: [],
      ability: { id: 1, name: "Stun", categories: [] },
    }],
  };
}

beforeEach(() => {
  clearCache("all-champions-", true);
  db.champions.mockReset().mockResolvedValue([champion(1)]);
  db.roster.mockReset().mockResolvedValue([6, 7].map(stars => ({
    id: String(stars), championId: 1, stars, isAscended: false, reservedForAttack: true,
  })));
});

it("shares the catalog across rarities but never caches personal rows or leaks reservations", async () => {
  const personal = await loadRosterCollection({ id: "owner", canManageAttackReservations: true });
  expect(db.roster).toHaveBeenCalledWith({
    where: { playerId: "owner" }, orderBy: [{ stars: "desc" }, { rank: "desc" }],
  });
  expect(personal.roster[0].champion).toBe(personal.allChampions[0]);
  expect(personal.roster[1].champion).toBe(personal.allChampions[0]);
  expect(personal.roster[0].reservedForAttack).toBe(true);
  expect(personal.abilities).toContainEqual(expect.objectContaining({ name: "Stun" }));
  expect(personal.allChampions[0].fullAbilities).toBeNull();
  const shared = await loadRosterCollection({ id: "owner", canManageAttackReservations: false });
  expect(shared.roster[0].reservedForAttack).toBe(false);
  expect((await loadRosterCollection()).roster).toEqual([]);
  expect(db.roster).toHaveBeenCalledTimes(2);
  expect(db.champions).toHaveBeenCalledOnce();
});

it("refreshes a stale catalog when a newly owned champion is missing", async () => {
  db.champions.mockResolvedValueOnce([]);
  const result = await loadRosterCollection({ id: "owner", canManageAttackReservations: true });
  expect(db.champions).toHaveBeenCalledTimes(2);
  expect(result.roster[0].champion).toBe(result.allChampions[0]);
});
