import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import {
  addPlayerRelic,
  updatePlayerRelic,
  removePlayerRelic,
  listPlayerRelics,
  getPlayerRelicState,
  importPlayerRelics,
} from "./playerRelicService";
import { recordPlayerPrestige } from "./playerPrestigeService";

const stamp = new Date("2026-10-27T08:00:00Z");
const rarity = {
  relicId: "r",
  sourceRarityId: "t6",
  stars: 6,
  maxRank: 5,
  maxSignature: 200,
  isCurrent: true,
  selectable: true,
  relic: {
    id: "r",
    name: "Test",
    shortName: "Test",
    slug: "test",
    type: "statcast",
    class: "TECH",
    portraitPath: "test.png",
    primaryAttribute: "Armor",
    secondaryAttribute: "Critical Rating",
    isCurrent: true,
    sourceHash: "a",
    importId: "b",
  },
  prestige: {
    sourceDefinitionHash: "a",
    sourcePackageHash: "b",
    ranks: [{ rank: 1, socketRanks: {}, prestigeBySignature: [100, 120] }],
  },
};
function fixture() {
  const player = { championPrestige: 10000, relicPrestige: 1000, summonerPrestige: 11000, relicPrestigeFromInventory: false };
  const row = {
    id: "owned",
    playerId: "p",
    relicId: "r",
    sourceRarityId: "t6",
    rank: 1,
    sigLevel: 0,
    createdAt: stamp,
    updatedAt: stamp,
    rarity: structuredClone(rarity),
  };
  const tx = {
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn().mockResolvedValue([player]),
    gameRelicRarity: { findFirst: vi.fn().mockResolvedValue(row.rarity), findMany: vi.fn() },
    player: { update: vi.fn(), findUniqueOrThrow: vi.fn().mockResolvedValue(player) },
    prestigeLog: { create: vi.fn() },
    playerRelic: {
      create: vi.fn().mockResolvedValue(row),
      createMany: vi.fn(),
      update: vi.fn(),
      findFirst: vi.fn().mockResolvedValue(row),
      findMany: vi.fn().mockResolvedValue([row]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const db = {
    ...tx,
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;
  return { db, tx, row };
}
describe("reviewed relic imports", () => {
  const build = { relicId: "r", stars: 6, rank: 1, sigLevel: 0, expectedPrestige: 100 };

  it.each([10, 180])("reads and inserts %i new exact pairs in two batch calls", async count => {
    const { db, tx, row } = fixture();
    tx.playerRelic.findMany.mockResolvedValue([]);
    const { prestige } = await getPlayerRelicState(db, "p");
    const entries = Array.from({ length: count }, (_, i) => ({
      ...build, relicId: `relic-${i}`, stars: i % 2 ? 5 : 6,
    }));
    const catalog = entries.map(({ relicId, stars }, i) => ({
      ...rarity, relicId, stars, sourceRarityId: `source-${i}`, maxRank: 1, maxSignature: 1,
    }));
    tx.gameRelicRarity.findMany.mockResolvedValue([...catalog].reverse());
    const inserted = catalog.map((item, i) => ({
      ...row, id: `owned-${i}`, relicId: item.relicId, sourceRarityId: item.sourceRarityId, rarity: item,
    }));
    tx.playerRelic.findMany.mockResolvedValueOnce([]).mockResolvedValue(inserted);
    const now = vi.spyOn(Date, "now").mockReturnValue(stamp.getTime());
    const result = await importPlayerRelics(db, "p", { revision: prestige.revision, entries })
      .finally(() => now.mockRestore());
    expect(result.entries).toHaveLength(count);
    expect(result.prestige.ready).toBe(count >= 30);
    expect(tx.prestigeLog.create).toHaveBeenCalledTimes(count >= 30 ? 1 : 0);
    expect(tx.gameRelicRarity.findFirst).not.toHaveBeenCalled();
    expect(tx.gameRelicRarity.findMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        OR: entries.map(({ relicId, stars }) => ({ relicId, stars })),
        selectable: true, isCurrent: true, relic: { isCurrent: true },
      },
      select: expect.any(Object),
    });
    expect(tx.playerRelic.createMany).toHaveBeenCalledExactlyOnceWith({
      data: catalog.map(({ relicId, sourceRarityId }, i) => ({
        playerId: "p", relicId, sourceRarityId, rank: 1, sigLevel: 0,
        createdAt: new Date(stamp.getTime() - count + i + 1),
      })),
    });
    expect(tx.playerRelic.create).not.toHaveBeenCalled();
    expect(tx.playerRelic.update).not.toHaveBeenCalled();
  });

  it("coalesces repeated builds and updates only changed rows in a mixed import", async () => {
    const { db, tx, row } = fixture();
    row.rarity.maxRank = 1;
    row.rarity.maxSignature = 1;
    row.createdAt = new Date(0);
    row.updatedAt = new Date(Date.now() + 60_000);
    const { prestige } = await getPlayerRelicState(db, "p");
    const upgrade = { ...build, sigLevel: 1, expectedPrestige: 120 };
    const lower = { ...build, stars: 5 };
    tx.gameRelicRarity.findMany.mockResolvedValue([row.rarity, { ...row.rarity, stars: 5, sourceRarityId: "t5" }]);
    await importPlayerRelics(db, "p", { revision: prestige.revision, entries: [lower, upgrade, lower] });
    expect(tx.playerRelic.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: row.id },
      data: { rank: 1, sigLevel: 1, updatedAt: new Date(row.updatedAt.getTime() + 1) },
    });
    expect(tx.playerRelic.createMany).toHaveBeenCalledExactlyOnceWith({
      data: [{ playerId: "p", relicId: "r", sourceRarityId: "t5", rank: 1, sigLevel: 0, createdAt: expect.any(Date) }],
    });
  });

  it("keeps the original write order when a recent addition overlaps the batch window", async () => {
    const { db, tx, row } = fixture();
    const { prestige } = await getPlayerRelicState(db, "p");
    const entries = ["first", "second", "third"].map(relicId => ({ ...build, relicId }));
    tx.gameRelicRarity.findMany.mockResolvedValue(entries.map(({ relicId }) => ({
      ...rarity, relicId, maxRank: 1, maxSignature: 1,
    })));
    const now = vi.spyOn(Date, "now").mockReturnValue(row.createdAt.getTime() + entries.length - 1);
    await importPlayerRelics(db, "p", { revision: prestige.revision, entries })
      .finally(() => now.mockRestore());
    expect(tx.playerRelic.createMany).not.toHaveBeenCalled();
    expect(tx.playerRelic.create.mock.calls).toEqual(entries.map(({ relicId }) => [{
      data: { playerId: "p", relicId, sourceRarityId: "t6", rank: 1, sigLevel: 0 },
    }]));
  });

  it("checks the revision before reading the catalog and rejects oversized or conflicting selections", async () => {
    const { db, tx } = fixture();
    const revision = "0".repeat(64);
    await expect(importPlayerRelics(db, "p", { revision, entries: [build] })).rejects.toMatchObject({ status: 409 });
    await expect(importPlayerRelics(db, "p", { revision, entries: Array(181).fill(build) })).rejects.toThrow();
    await expect(importPlayerRelics(db, "p", {
      revision, entries: [build, { ...build, expectedPrestige: 120 }],
    })).rejects.toMatchObject({ status: 422 });
    expect(tx.$queryRaw).toHaveBeenCalledOnce();
    expect(tx.gameRelicRarity.findMany).not.toHaveBeenCalled();
    expect(tx.playerRelic.createMany).not.toHaveBeenCalled();
  });

  it("reports the first invalid selection in review order and never inserts a valid prefix", async () => {
    const { db, tx } = fixture();
    const { prestige } = await getPlayerRelicState(db, "p");
    const valid = { ...build, relicId: "new" };
    const stale = { ...build, relicId: "stale" };
    const missing = { ...build, stars: 4 };
    const current = { ...rarity, relicId: valid.relicId, maxRank: 1, maxSignature: 1 };
    tx.gameRelicRarity.findMany.mockResolvedValue([
      { ...current, relicId: stale.relicId, prestige: { ...current.prestige, sourcePackageHash: "old" } },
      current,
    ]);
    await expect(importPlayerRelics(db, "p", {
      revision: prestige.revision, entries: [valid, stale, missing],
    })).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/no longer matches/) });
    await expect(importPlayerRelics(db, "p", {
      revision: prestige.revision, entries: [valid, missing, stale],
    })).rejects.toMatchObject({ status: 422, message: expect.stringMatching(/no longer available/) });
    expect(tx.playerRelic.createMany).not.toHaveBeenCalled();
    expect(tx.prestigeLog.create).not.toHaveBeenCalled();
  });
});
describe("player relic inventory", () => {
  it.each([29, 30, 31])("calculates prestige by default at 30 valid relics (%i owned)", async count => {
    const { db, tx, row } = fixture();
    row.rarity.maxRank = 1;
    row.rarity.maxSignature = 1;
    tx.playerRelic.findMany.mockResolvedValue(Array.from({length:count}, (_, i) => ({...row,id:`owned-${i}`})));
    await addPlayerRelic(db, 'p', {relicId:'r',stars:6,rank:1,sigLevel:0});
    if (count < 30) expect(tx.player.update).not.toHaveBeenCalled();
    else expect(tx.player.update).toHaveBeenCalledWith(expect.objectContaining({data:{championPrestige:10000,relicPrestige:100,summonerPrestige:10100,relicPrestigeFromInventory:true}}));
  });
  it("keeps eligible collection prestige authoritative during a manual or profile screenshot update", async () => {
    const { db, tx, row } = fixture();
    row.rarity.maxRank = 1;
    row.rarity.maxSignature = 1;
    tx.playerRelic.findMany.mockResolvedValue(Array.from({length:30}, (_, i) => ({...row,id:`owned-${i}`})));
    expect(await recordPlayerPrestige(db, 'p', {championPrestige:20000,relicPrestige:5000})).toEqual({championPrestige:20000,relicPrestige:100,summonerPrestige:20100,relicPrestigeFromInventory:true});
    expect(tx.prestigeLog.create).toHaveBeenCalledOnce();
  });
  it("adds an exact variant/rarity to the authenticated player without touching account prestige", async () => {
    const { db, tx } = fixture();
    const result = await addPlayerRelic(db, "p", {
      relicId: "r",
      stars: 6,
      rank: 1,
      sigLevel: 0,
    });
    expect(tx.playerRelic.create.mock.calls[0][0].data).toEqual({
      playerId: "p",
      relicId: "r",
      sourceRarityId: "t6",
      rank: 1,
      sigLevel: 0,
    });
    expect(result).toMatchObject({ id: "owned", prestige: null }); // incomplete capture must not become an estimate
  });
  it.each([
    { rank: 6, sigLevel: 0 },
    { rank: 1, sigLevel: 201 },
    { rank: 0, sigLevel: 0 },
    { rank: 1.5, sigLevel: 0 },
  ])("rejects invalid builds %j before writing", async (build) => {
    const { db, tx } = fixture();
    await expect(
      addPlayerRelic(db, "p", { relicId: "r", stars: 6, ...build }),
    ).rejects.toThrow();
    expect(tx.playerRelic.create).not.toHaveBeenCalled();
  });
  it("rejects unavailable rarity and retired relics", async () => {
    const { db, tx } = fixture();
    tx.gameRelicRarity.findFirst.mockResolvedValueOnce(null);
    await expect(
      addPlayerRelic(db, "p", { relicId: "r", stars: 4, rank: 1, sigLevel: 0 }),
    ).rejects.toThrow(/available/i);
    expect(tx.playerRelic.create).not.toHaveBeenCalled();
  });
  it("does not overwrite an existing relic on duplicate add", async () => {
    const { db, tx } = fixture();
    tx.playerRelic.create.mockRejectedValue({ code: "P2002" });
    await expect(
      addPlayerRelic(db, "p", { relicId: "r", stars: 6, rank: 1, sigLevel: 0 }),
    ).rejects.toThrow(/already/i);
  });
  it("scopes reads and mutations to the active profile", async () => {
    const { db, tx } = fixture();
    tx.playerRelic.findFirst.mockResolvedValue(null);
    await expect(
      updatePlayerRelic(db, "other", {
        id: "owned",
        updatedAt: stamp.toISOString(),
        rank: 2,
        sigLevel: 0,
      }),
    ).rejects.toThrow(/found/i);
    expect(tx.playerRelic.findFirst.mock.calls[0][0].where).toEqual({
      id: "owned",
      playerId: "other",
    });
    expect(tx.playerRelic.updateMany).not.toHaveBeenCalled();
    await listPlayerRelics(db, "other");
    expect(tx.playerRelic.findMany.mock.calls[0][0].where).toEqual({
      playerId: "other",
    });
    expect(tx.playerRelic.findMany.mock.calls[0][0].orderBy).toEqual([
      { rarity: { stars: "desc" } }, { createdAt: "desc" },
    ]);
  });
  it("rejects stale updates without losing the newer build", async () => {
    const { db, tx } = fixture();
    tx.playerRelic.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      updatePlayerRelic(db, "p", {
        id: "owned",
        updatedAt: stamp.toISOString(),
        rank: 2,
        sigLevel: 0,
      }),
    ).rejects.toThrow(/changed/i);
    expect(tx.playerRelic.updateMany.mock.calls[0][0].where).toEqual({
      id: "owned",
      playerId: "p",
      updatedAt: stamp,
    });
  });
  it("scopes removal by owner and version", async () => {
    const { db, tx } = fixture();
    await removePlayerRelic(db, "p", {
      id: "owned",
      updatedAt: stamp.toISOString(),
    });
    expect(tx.playerRelic.deleteMany.mock.calls[0][0].where).toEqual({
      id: "owned",
      playerId: "p",
      updatedAt: stamp,
    });
  });
  it("looks up exact prestige and hides stale source bindings", async () => {
    const { db, row } = fixture();
    row.rarity.maxRank = 1;
    row.rarity.maxSignature = 1;
    expect((await listPlayerRelics(db, "p"))[0].prestige).toBe(100);
    row.rarity.prestige.sourcePackageHash = "stale";
    expect((await listPlayerRelics(db, "p"))[0].prestige).toBeNull();
  });
});
