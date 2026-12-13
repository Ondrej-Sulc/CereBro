import { beforeEach, expect, it, vi } from "vitest";
import { clearCache } from "@/lib/cache";
import { getCachedAllChampions, getCachedChampionOptions, getCachedChampions } from "./champions";

const mocks = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  champion: { findMany: mocks.findMany },
  championAbilityResistance: { findMany: async () => [] },
} }));

beforeEach(() => {
  clearCache("all-champions-", true);
  mocks.findMany.mockReset();
});

it("fetches only playable champion picker fields for war video filters", async () => {
  mocks.findMany.mockResolvedValue([]);
  await Promise.all([getCachedChampionOptions(), getCachedChampionOptions()]);
  expect(mocks.findMany).toHaveBeenCalledOnce();
  expect(mocks.findMany).toHaveBeenCalledWith({
    where: { isPlayable: true }, orderBy: { name: "asc" },
    select: { id: true, name: true, class: true, images: true },
  });
});

it("shares a single catalog across simultaneous public and playable reads without mixing their results", async () => {
  const rows = [true, false].map((isPlayable, i) => ({
    id: i + 1, name: "Test " + i, isPlayable, tags: [], gameId: null,
    abilities: [{
      id: i + 10, type: "ABILITY", source: "source " + i,
      ability: { id: 1, name: "Test", categories: [] },
      synergyChampions: [{ champion: { name: "Partner", images: {}, class: "TECH" } }],
    }],
  }));
  mocks.findMany.mockResolvedValue(rows);
  const [all, playable] = await Promise.all([getCachedAllChampions(), getCachedChampions()]);
  expect(mocks.findMany).toHaveBeenCalledOnce();
  expect(playable.map(c => c.id)).toEqual([1]);
  expect(all.map(c => c.id)).toEqual([1, 2]);
  const [first, second] = all.map(c => c.abilities![0]);
  expect(first).toMatchObject({ id: 10, source: "source 0" });
  expect(second).toMatchObject({ id: 11, source: "source 1" });
  expect(first.ability).toBe(second.ability);
  expect(first).toMatchObject({ synergyChampions: rows[0].abilities[0].synergyChampions });
  expect(Reflect.get(first, "synergyChampions")[0]).toBe(Reflect.get(second, "synergyChampions")[0]);
});
