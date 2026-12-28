import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  members: vi.fn(), war: vi.fn(), tactics: vi.fn(), roster: vi.fn(), kits: vi.fn(),
  transaction: vi.fn(), resistances: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  player: { findMany: mocks.members }, war: { findFirst: mocks.war }, warTactic: { findMany: mocks.tactics },
  roster: { findMany: mocks.roster }, champion: { findMany: mocks.kits },
  $transaction: mocks.transaction,
} }));
vi.mock("@/lib/with-request-context", () => ({ withActionContext: (_name: string, fn: unknown) => fn }));
vi.mock("@/lib/data/champion-resistances", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/data/champion-resistances")>(), getResistanceIndex: mocks.resistances,
}));

import { getAllianceRoster } from "./alliance-roster";

describe("alliance roster filter data", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.transaction.mockImplementation(reads => Promise.all(reads));
    mocks.members.mockResolvedValue([{ id: "player", ingameName: "Player", battlegroup: 1, avatar: null }]);
    mocks.war.mockResolvedValue({ season: 65 });
    mocks.tactics.mockResolvedValue([{ attackTagId: "hero", defenseTagId: null }]);
    mocks.resistances.mockResolvedValue(new Map());
  });

  it("retains source metadata, target icons, partner bindings and roster identity for shared filters and previews", async () => {
    const link = { id: 12, type: "ABILITY", source: "Incoming Bleed potency is reduced.", effectForm: "PASSIVE", effectDirection: "GAIN",
      ability: { name: "Resistance", categories: [], iconUrl: null, gameGlossaryTermId: null, description: null, gameGlossaryTerm: null }, synergyChampions: [] };
    const target = { name: "Bleed", iconUrl: "bleed.svg", description: null, gameGlossaryTermId: "bleed", gameGlossaryTerm: null, categories: [] };
    const champion = { id: 7, gameId: "hulk", slug: "champion", name: "Champion", class: "SKILL", images: {}, tags: [{ id: "hero", name: "Hero" }], abilities: [link] };
    const roster = { id: "roster-1", playerId: "player", championId: 7, stars: 7, rank: 4, sigLevel: 200, isAwakened: true, isAscended: true, ascensionLevel: 2 };
    mocks.kits.mockResolvedValue([champion]);
    mocks.roster.mockResolvedValue([roster, { ...roster, id: "roster-2", stars: 6 }]);
    mocks.resistances.mockResolvedValue(new Map([[link.id, [{ championAbilityLink: link, effect: target, mechanism: "POTENCY", percent: 80 }]]]));

    const rows = await getAllianceRoster("alliance");
    expect(mocks.roster.mock.calls[0][0].where).toEqual({ playerId: { in: ["player"] } });
    expect(mocks.transaction).toHaveBeenCalledWith(
      [mocks.roster.mock.results[0].value, mocks.kits.mock.results[0].value],
      { isolationLevel: "RepeatableRead" },
    );
    expect(mocks.roster.mock.calls[0][0].select).toEqual(Object.fromEntries(Object.keys(roster).map(key => [key, true])));
    expect(mocks.kits).toHaveBeenCalledOnce();
    expect(mocks.kits.mock.calls[0][0].where).toEqual({ roster: { some: { playerId: { in: ["player"] } } } });
    expect(mocks.kits.mock.calls[0][0].select.abilities.select).toMatchObject({ id: true, effectForm: true, effectDirection: true });
    expect(rows[0]).toMatchObject({ id: "roster-1", playerId: "player", ascensionLevel: 2, tactics: { attack: true, defense: false },
      champion: { slug: "champion", abilities: [{ effectForm: "PASSIVE", effectDirection: "GAIN", resistances: [{ effect: target, mechanism: "POTENCY", percent: 80 }] }] } });
    expect(rows[1].champion).toBe(rows[0].champion);
    expect(mocks.kits.mock.calls[0][0].select.gameId).toBe(true);
    expect(rows[0].champion.ascendableRarities).toEqual([6, 5, 4]);
    expect(mocks.roster).toHaveBeenCalledOnce();
    expect(mocks.resistances).toHaveBeenCalledOnce();
  });

  it("preserves roster order and ownership when kits arrive in a different order", async () => {
    mocks.members.mockResolvedValue([
      { id: "p1", ingameName: "First", battlegroup: 1, avatar: null },
      { id: "p2", ingameName: "Second", battlegroup: null, avatar: "avatar" },
    ]);
    mocks.roster.mockResolvedValue([
      { id: "b", playerId: "p2", championId: 8, stars: 6 },
      { id: "a", playerId: "p1", championId: 7, stars: 7 },
      { id: "c", playerId: "p1", championId: 8, stars: 5 },
    ]);
    mocks.kits.mockResolvedValue([
      { id: 7, tags: [], abilities: [] },
      { id: 8, tags: [{ id: 42, name: "Villain" }], abilities: [] },
    ]);
    mocks.tactics.mockResolvedValue([{ attackTagId: null, defenseTagId: 42 }]);

    const rows = await getAllianceRoster("alliance", 66);
    expect(mocks.members.mock.calls[0][0].where).toEqual({ allianceId: "alliance" });
    expect(mocks.war).not.toHaveBeenCalled();
    expect(mocks.tactics.mock.calls[0][0].where).toEqual({ season: 66 });
    expect(rows).toMatchObject([
      { id: "b", ingameName: "Second", avatar: "avatar", battlegroup: null, champion: { id: 8 }, stars: 6, tactics: { defense: true } },
      { id: "a", ingameName: "First", champion: { id: 7 }, stars: 7, tactics: { defense: false } },
      { id: "c", ingameName: "First", champion: { id: 8 }, stars: 5, tactics: { defense: true } },
    ]);
    expect(rows[0].champion).toBe(rows[2].champion);
  });

  it("skips resistance reads when the batch finds no roster entries", async () => {
    mocks.roster.mockResolvedValue([]);
    mocks.kits.mockResolvedValue([]);
    expect(await getAllianceRoster("alliance")).toEqual([]);
    expect(mocks.resistances).not.toHaveBeenCalled();
  });

  it("keeps overlapping alliance reads separate while one kit lookup is delayed", async () => {
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    mocks.members.mockImplementation(({ where }) => [{ id: where.allianceId, ingameName: where.allianceId }]);
    mocks.roster.mockImplementation(({ where }) => [{ playerId: where.playerId.in[0], championId: 7 }]);
    mocks.kits.mockImplementation(async ({ where }) => {
      const owner = where.roster.some.playerId.in[0];
      if (owner === "first") await pending;
      return [{ id: 7, tags: [], abilities: [], name: owner }];
    });

    const first = getAllianceRoster("first");
    const second = await getAllianceRoster("second");
    release();
    expect(second).toMatchObject([{ playerId: "second", champion: { name: "second" } }]);
    await expect(first).resolves.toMatchObject([{ playerId: "first", champion: { name: "first" } }]);
  });

  it("propagates a transaction timeout without retrying until the caller requests fresh data", async () => {
    const error = new Error("lock timeout");
    mocks.transaction.mockRejectedValueOnce(error);
    mocks.roster.mockResolvedValue([{ id: "r", playerId: "player", championId: 7 }]);
    mocks.kits.mockResolvedValue([{ id: 7, tags: [], abilities: [] }]);

    await expect(getAllianceRoster("alliance")).rejects.toBe(error);
    expect(mocks.transaction).toHaveBeenCalledOnce();
    expect(mocks.resistances).not.toHaveBeenCalled();
    await expect(getAllianceRoster("alliance")).resolves.toMatchObject([{ id: "r", champion: { id: 7 } }]);
    expect(mocks.roster).toHaveBeenCalledTimes(2);
  });

  it("fails instead of returning a partial roster if a required kit is missing", async () => {
    mocks.roster.mockResolvedValue([{ id: "r", playerId: "player", championId: 7 }]);
    mocks.kits.mockResolvedValue([]);
    await expect(getAllianceRoster("alliance")).rejects.toThrow("Missing champion 7");
  });

  it("returns an empty roster without fetching kits when the alliance has no members", async () => {
    mocks.members.mockResolvedValue([]);
    expect(await getAllianceRoster("empty")).toEqual([]);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.roster).not.toHaveBeenCalled();
    expect(mocks.resistances).not.toHaveBeenCalled();
  });
});
