import { describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  addPlayerRelic,
  listPlayerRelics,
  updatePlayerRelic,
  removePlayerRelic,
  getPlayerRelicState,
  importPlayerRelics,
} from "./playerRelicService";
import { recordChampionPrestige, recordPlayerPrestige, reconcilePlayerRelicPrestige } from "./playerPrestigeService";

const connection = process.env.RELIC_TEST_DATABASE_URL;
describe.skipIf(!connection)("player relic inventory in PostgreSQL", () => {
  async function withInventory(run: (db: PrismaClient) => Promise<void>) {
    const url = new URL(connection!);
    expect(["localhost", "127.0.0.1", "[::1]"]).toContain(url.hostname);
    const schema = `player_relic_test_${randomUUID().replaceAll("-", "")}`;
    url.searchParams.set("schema", schema);
    const db = new PrismaClient({
      datasources: { db: { url: url.toString() } },
    });
    let created = false;
    try {
      await db.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
      created = true;
      await db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL search_path TO "${schema}"`);
        await tx.$executeRawUnsafe(
          `CREATE TYPE "ChampionClass" AS ENUM ('SCIENCE','SKILL','MYSTIC','COSMIC','TECH','MUTANT','SUPERIOR')`,
        );
        await tx.$executeRawUnsafe(
          `CREATE TABLE "Player" ("id" TEXT PRIMARY KEY, "relicPrestige" INTEGER, "championPrestige" INTEGER, "summonerPrestige" INTEGER, "updatedAt" TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`,
        );
        await tx.$executeRawUnsafe(`CREATE TABLE "PrestigeLog" ("id" SERIAL PRIMARY KEY, "playerId" TEXT NOT NULL REFERENCES "Player"("id") ON DELETE CASCADE, "relicPrestige" INTEGER NOT NULL, "championPrestige" INTEGER NOT NULL, "summonerPrestige" INTEGER NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
        for (const name of [
          "20261025170000_add_relic_catalog",
          "20261025171000_add_relic_scaling_projection",
          "20261026130000_add_relic_prestige",
          "20261026154000_bind_relic_prestige_source",
          "20261027100000_add_player_relic_inventory",
          "20261028110000_add_inventory_prestige",
        ]) {
          const sql = await fs.readFile(
            path.resolve("prisma/migrations", name, "migration.sql"),
            "utf8",
          );
          for (const statement of sql
            .replace(/^\s*--.*$/gm, "")
            .split(";")
            .map((s) => s.trim())
            .filter(Boolean))
            await tx.$executeRawUnsafe(statement);
        }
      });
      await db.$executeRaw`INSERT INTO "Player" ("id", "relicPrestige") VALUES ('a', 1234), ('b', 5678)`;
      await db.gameRelicImport.create({
        data: {
          id: "fixture",
          generatedAt: new Date(),
          manifest: {},
          snapshot: {},
        },
      });
      await run(db);
    } finally {
      if (created) {
        expect(schema).toMatch(/^player_relic_test_[a-f0-9]{32}$/);
        await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
      }
      await db.$disconnect();
    }
  }

  it("isolates profiles and variants, rejects duplicates/stale edits, and preserves saved retired relics", () =>
    withInventory(async db => {
      for (const id of ["variant-armor", "variant-resistance"]) {
        await db.gameRelic.create({
          data: {
            id,
            slug: id,
            name: id,
            shortName: id,
            type: "statcast",
            class: "TECH",
            familyKey: "same-family",
            portraitPath: "test.png",
            definition: {},
            sourceHash: id,
            importId: "fixture",
            rarities: {
              create: [5, 6].map((stars, index) => ({
                sourceRarityId: `t${stars}`,
                stars,
                sourceOrderIndex: index,
                maxRank: 2,
                maxSignature: 1,
                selectable: true,
                raw: {},
              })),
            },
          },
        });
        await db.gameRelicPrestige.create({
          data: {
            relicId: id,
            sourceRarityId: "t6",
            sourceDefinitionHash: id,
            sourcePackageHash: "fixture",
            gameAssemblyHash: "test",
            captureHash: "test",
            capturedAt: new Date(),
            ranks: [1, 2].map((rank) => ({
              rank,
              socketRanks: {},
              prestigeBySignature: [rank * 100, rank * 100 + 25],
            })),
          },
        });
      }
      const build = {
        relicId: "variant-armor",
        stars: 6,
        rank: 1,
        sigLevel: 0,
      };
      const a = await addPlayerRelic(db, "a", build);
      expect(a.prestige).toBe(100);
      await expect(addPlayerRelic(db, "a", build)).rejects.toThrow(
        /already own/i,
      );
      await expect(
        addPlayerRelic(db, "a", { ...build, rank: 3 }),
      ).rejects.toThrow(/limits/i);
      await addPlayerRelic(db, "b", build);
      await addPlayerRelic(db, "a", {
        ...build,
        relicId: "variant-resistance",
      });
      await addPlayerRelic(db, "a", { ...build, stars: 5 });
      expect(await listPlayerRelics(db, "a")).toHaveLength(3);
      expect(await listPlayerRelics(db, "b")).toHaveLength(1);
      const beforeImport = await getPlayerRelicState(db, 'a');
      const scanBuild = { ...build, expectedPrestige: 100 };
      await expect(importPlayerRelics(db, 'a', { revision: beforeImport.prestige.revision, entries: [
        { ...scanBuild, relicId: 'variant-resistance', rank: 2, expectedPrestige: 200 }, { ...scanBuild, stars: 3 },
      ] })).rejects.toThrow(/available/);
      expect(await getPlayerRelicState(db, 'a')).toEqual(beforeImport);
      await expect(importPlayerRelics(db, 'a', { revision: beforeImport.prestige.revision, entries: [scanBuild, { ...scanBuild, rank: 2 }] })).rejects.toThrow(/conflicting/i);
      await expect(importPlayerRelics(db, 'a', { revision: beforeImport.prestige.revision, entries: [{ ...scanBuild, expectedPrestige: 101 }] })).rejects.toThrow(/no longer matches/);
      const imported = await importPlayerRelics(db, 'a', { revision: beforeImport.prestige.revision, entries: [
        scanBuild, scanBuild, { ...scanBuild, relicId: 'variant-resistance', rank: 2, expectedPrestige: 200 },
      ] });
      expect(imported.entries).toHaveLength(3); // exact duplicate scans coalesce; unrelated owned rarities survive
      expect(imported.entries.find(e => e.relicId === 'variant-resistance')?.rank).toBe(2);
      expect(imported.entries.find(e => e.id === a.id)?.updatedAt).toBe(a.updatedAt); // no-op stays a no-op
      await expect(importPlayerRelics(db, 'a', { revision: beforeImport.prestige.revision, entries: [scanBuild] })).rejects.toThrow(/changed/i);
      expect((await listPlayerRelics(db, 'b'))[0].rank).toBe(1);
      await expect(
        updatePlayerRelic(db, "b", {
          id: a.id,
          updatedAt: a.updatedAt,
          rank: 2,
          sigLevel: 1,
        }),
      ).rejects.toThrow(/not found/i);
      await expect(
        removePlayerRelic(db, "b", { id: a.id, updatedAt: a.updatedAt }),
      ).rejects.toThrow();
      const edited = await updatePlayerRelic(db, "a", {
        id: a.id,
        updatedAt: a.updatedAt,
        rank: 2,
        sigLevel: 1,
      });
      expect(edited.prestige).toBe(225);
      await expect(
        updatePlayerRelic(db, "a", {
          id: a.id,
          updatedAt: a.updatedAt,
          rank: 1,
          sigLevel: 0,
        }),
      ).rejects.toThrow(/changed/i);
      await expect(
        removePlayerRelic(db, "a", { id: a.id, updatedAt: a.updatedAt }),
      ).rejects.toThrow(/changed/i);
      await db.gameRelic.update({
        where: { id: build.relicId },
        data: { isCurrent: false },
      });
      const retired = (await listPlayerRelics(db, "a")).find(
        (entry) => entry.id === a.id,
      )!;
      expect(retired).toMatchObject({
        current: false,
        prestige: null,
        rank: 2,
        sigLevel: 1,
      });
      await expect(
        updatePlayerRelic(db, "a", {
          id: a.id,
          updatedAt: edited.updatedAt,
          rank: 1,
          sigLevel: 0,
        }),
      ).rejects.toThrow(/available/i);
      await expect(
        db.gameRelic.delete({ where: { id: build.relicId } }),
      ).rejects.toThrow(/foreign key constraint/i);
      await removePlayerRelic(db, "a", {
        id: a.id,
        updatedAt: edited.updatedAt,
      });
      expect(
        (await listPlayerRelics(db, "a")).some((entry) => entry.id === a.id),
      ).toBe(false);
      expect(await db.$queryRaw`SELECT "id", "relicPrestige" FROM "Player" ORDER BY "id"`).toEqual([
        { id: "a", relicPrestige: 1234 },
        { id: "b", relicPrestige: 5678 },
      ]);
      await db.$executeRaw`DELETE FROM "Player" WHERE "id" = 'a'`;
      expect(await listPlayerRelics(db, "a")).toEqual([]);
      expect(await listPlayerRelics(db, "b")).toHaveLength(1);

      // Existing manual values survive an incomplete inventory and missing data.
      let state = await getPlayerRelicState(db, "b");
      expect(state.prestige).toMatchObject({ready:false,automatic:false,recorded:5678});
      await removePlayerRelic(db, "b", { id: state.entries[0].id, updatedAt: state.entries[0].updatedAt });
      await recordPlayerPrestige(db, "b", { championPrestige: 30000, relicPrestige: 2000 });
      for (let i = 0; i < 32; i++) {
        const id = `prestige-${i}`;
        await db.gameRelic.create({ data: {
          id, slug: id, name: id, shortName: id, type: i % 2 ? "statcast" : "battlecast", class: "TECH", familyKey: id,
          portraitPath: "test.png", definition: {}, sourceHash: id, importId: "fixture",
          rarities: { create: { sourceRarityId: "t6", stars: 6, sourceOrderIndex: 0, maxRank: 2, maxSignature: 1, selectable: true, raw: {} } },
        } });
        await db.gameRelicPrestige.create({ data: {
          relicId: id, sourceRarityId: "t6", sourceDefinitionHash: id, sourcePackageHash: "fixture",
          gameAssemblyHash: "test", captureHash: "test", capturedAt: new Date(),
          ranks: [1, 2].map((rank) => ({ rank, socketRanks: {}, prestigeBySignature: [rank * 100, rank * 100 + 25] })),
        } });
        if (i < 30) await addPlayerRelic(db, "b", { relicId: id, stars: 6, rank: 1, sigLevel: 0 });
        if (i === 28) expect((await getPlayerRelicState(db, "b")).prestige).toMatchObject({recorded:2000,automatic:false,ready:false});
      }
      state = await getPlayerRelicState(db, "b");
      expect(state.prestige).toMatchObject({ average: 100, recorded: 100, automatic: true, ready: true, summoner: 30100 });
      // Existing opted-out collections are reconciled through the same locked calculation.
      await db.$executeRaw`UPDATE "Player" SET "relicPrestigeFromInventory" = false, "relicPrestige" = 2000, "summonerPrestige" = 32000 WHERE "id" = 'b'`;
      const preview = await reconcilePlayerRelicPrestige(db, 'b');
      expect(preview).toMatchObject({changed:true,applied:false,ready:true,ownedCount:30,next:{relicPrestige:100,summonerPrestige:30100,relicPrestigeFromInventory:true}});
      expect((await getPlayerRelicState(db,'b')).prestige.recorded).toBe(2000);
      await reconcilePlayerRelicPrestige(db, 'b', {apply:true});
      const reconciledLogs = await db.prestigeLog.count({where:{playerId:'b'}});
      expect(await reconcilePlayerRelicPrestige(db, 'b', {apply:true})).toMatchObject({changed:false});
      expect(await db.prestigeLog.count({where:{playerId:'b'}})).toBe(reconciledLogs);
      const active = await getPlayerRelicState(db, 'b');
      const row = active.entries[0];
      const upgraded = await updatePlayerRelic(db, "b", { id: row.id, updatedAt: row.updatedAt, rank: 2, sigLevel: 1 });
      expect((await getPlayerRelicState(db, "b")).prestige).toMatchObject({ recorded: 104, summoner: 30104 });
      const extra = await addPlayerRelic(db, "b", { relicId: "prestige-30", stars: 6, rank: 2, sigLevel: 1 });
      expect((await getPlayerRelicState(db, "b")).prestige.recorded).toBe(108);
      await removePlayerRelic(db, "b", { id: extra.id, updatedAt: extra.updatedAt });
      expect((await getPlayerRelicState(db, "b")).prestige.recorded).toBe(104);
      // Deleting below 30 pauses sync; recorded values never become a partial average.
      const low = active.entries[1];
      await removePlayerRelic(db, "b", { id: low.id, updatedAt: low.updatedAt });
      state = await getPlayerRelicState(db, "b");
      expect(state.prestige).toMatchObject({ ready: false, recorded: 104, automatic: false });
      const replacement = await addPlayerRelic(db, "b", { relicId: low.relicId, stars: 6, rank: 1, sigLevel: 0 });
      // Unknown data pauses updates even if the other 30 ratings are known.
      await db.gameRelicPrestige.update({ where: { relicId_sourceRarityId: { relicId: "prestige-31", sourceRarityId: "t6" } }, data: { sourcePackageHash: "drift" } });
      const unknown = await addPlayerRelic(db, "b", { relicId: "prestige-31", stars: 6, rank: 1, sigLevel: 0 });
      await updatePlayerRelic(db, "b", { id: replacement.id, updatedAt: replacement.updatedAt, rank: 2, sigLevel: 1 });
      expect((await getPlayerRelicState(db, "b")).prestige).toMatchObject({ ready: false, missingCount: 1, recorded: 104 });
      await removePlayerRelic(db, "b", { id: unknown.id, updatedAt: unknown.updatedAt });
      expect((await getPlayerRelicState(db, "b")).prestige.recorded).toBe(108);
      // Inventory, aggregates and history roll back together if logging fails.
      await db.$executeRawUnsafe(`ALTER TABLE "PrestigeLog" ADD CONSTRAINT "reject_fixture_log" CHECK ("relicPrestige" <= 108) NOT VALID`);
      const another = (await listPlayerRelics(db, "b")).find((entry) => entry.rank === 1)!;
      await expect(updatePlayerRelic(db, "b", { id: another.id, updatedAt: another.updatedAt, rank: 2, sigLevel: 1 })).rejects.toThrow();
      expect((await listPlayerRelics(db, "b")).find((entry) => entry.id === another.id)?.rank).toBe(1);
      expect((await getPlayerRelicState(db, "b")).prestige.recorded).toBe(108);
      await db.$executeRawUnsafe(`ALTER TABLE "PrestigeLog" DROP CONSTRAINT "reject_fixture_log"`);
      // Concurrent champion/relic writes preserve the latest value of both components.
      await Promise.all([
        recordChampionPrestige(db, "b", 31000),
        updatePlayerRelic(db, "b", { id: upgraded.id, updatedAt: upgraded.updatedAt, rank: 1, sigLevel: 0 }),
      ]);
      state = await getPlayerRelicState(db, "b");
      expect(state.prestige).toMatchObject({ champion: 31000, recorded: 104, summoner: 31104 });
      const logs = await db.prestigeLog.count({ where: { playerId: "b" } });
      await recordChampionPrestige(db, "b", 31000);
      expect(await db.prestigeLog.count({ where: { playerId: "b" } })).toBe(logs);
      // Manual edits and profile OCR cannot opt an eligible collection out.
      await recordPlayerPrestige(db, "b", { relicPrestige: 1800 });
      state = await getPlayerRelicState(db, "b");
      expect(state.prestige).toMatchObject({ automatic: true, recorded: 104, summoner: 31104 });
      await updatePlayerRelic(db, "b", { id: another.id, updatedAt: another.updatedAt, rank: 2, sigLevel: 1 });
      expect((await getPlayerRelicState(db, "b")).prestige.recorded).toBe(108);
      await recordPlayerPrestige(db, "b", { relicPrestige: 1900, championPrestige: 32000 });
      state = await getPlayerRelicState(db, "b");
      expect(state.prestige).toMatchObject({ automatic: true, recorded: 108, summoner: 32108, champion: 32000 });
      const batch = state.entries.filter(entry => entry.rank === 1).slice(0, 2).map(entry => ({ relicId: entry.relicId, stars: entry.stars, rank: 2, sigLevel: 1, expectedPrestige: 225 }));
      const logsBeforeImport = await db.prestigeLog.count({ where: { playerId: 'b' } });
      const batchResult = await importPlayerRelics(db, 'b', { revision: state.prestige.revision, entries: batch });
      expect(batchResult.prestige.automatic).toBe(true);
      expect(batchResult.prestige.recorded).toBe(batchResult.prestige.average);
      expect(batchResult.prestige.summoner).toBe(32000 + batchResult.prestige.average!);
      expect(await db.prestigeLog.count({ where: { playerId: 'b' } })).toBe(logsBeforeImport+1);
      // Importing the 30th item activates calculation once for the whole batch.
      await db.$executeRaw`INSERT INTO "Player" ("id", "championPrestige", "relicPrestige", "summonerPrestige") VALUES ('a', 20000, 500, 20500)`;
      for (let i = 0; i < 29; i++) await addPlayerRelic(db,'a',{relicId:`prestige-${i}`,stars:6,rank:1,sigLevel:0});
      const beforeThirty = await getPlayerRelicState(db,'a');
      expect(beforeThirty.prestige).toMatchObject({recorded:500,automatic:false});
      const thirty = await importPlayerRelics(db,'a',{revision:beforeThirty.prestige.revision,entries:[{relicId:'prestige-29',stars:6,rank:1,sigLevel:0,expectedPrestige:100}]});
      expect(thirty.prestige).toMatchObject({recorded:100,summoner:20100,automatic:true,ready:true});
      expect(await db.prestigeLog.count({where:{playerId:'a'}})).toBe(1);
    }), 30000);

  it("imports 180 new builds in inventory order and rolls back a failed mixed import", () =>
    withInventory(async db => {
      // Import two rarities per relic at the review limit, with the lower stars first.
      const ids = Array.from({ length: 92 }, (_, i) => `batch-${i}`);
      await db.gameRelic.createMany({ data: ids.map(id => ({
        id, slug: id, name: id, shortName: id, type: "statcast", class: "TECH" as const, familyKey: id,
        portraitPath: "test.png", definition: {}, sourceHash: id, importId: "fixture",
      })) });
      const pairs = [5, 6].flatMap(stars => ids.map(relicId => ({ relicId, stars })));
      await db.gameRelicRarity.createMany({ data: pairs.map(({ relicId, stars }) => ({
        relicId, stars, sourceRarityId: `tier-${stars}`, sourceOrderIndex: stars - 5,
        maxRank: 1, maxSignature: 1, selectable: true, raw: {},
      })) });
      await db.gameRelicPrestige.createMany({ data: pairs.map(({ relicId, stars }) => ({
        relicId, sourceRarityId: `tier-${stars}`, sourceDefinitionHash: relicId, sourcePackageHash: "fixture",
        gameAssemblyHash: "test", captureHash: "test", capturedAt: new Date(),
        ranks: [{ rank: 1, socketRanks: {}, prestigeBySignature: [stars * 100, stars * 100 + 25] }],
      })) });
      await db.$executeRaw`UPDATE "Player" SET "championPrestige" = 20000 WHERE "id" = 'a'`;
      await db.playerRelic.create({ data: {
        playerId: "a", relicId: "batch-90", sourceRarityId: "tier-6", rank: 1, createdAt: new Date(Date.now() - 1000),
      } });
      const before = await getPlayerRelicState(db, "a");
      const [older] = before.entries;
      const entries = pairs.filter(pair => pair.relicId !== "batch-90" && pair.relicId !== "batch-91")
        .map(pair => ({ ...pair, rank: 1, sigLevel: 0, expectedPrestige: pair.stars * 100 }));
      const full = await importPlayerRelics(db, "a", { revision: before.prestige.revision, entries });
      const added = full.entries.filter(e => e.id !== older.id);
      expect(added).toHaveLength(180);
      expect(new Set(added.map(e => e.id)).size).toBe(180);
      const stored = await db.playerRelic.findMany({
        where: { playerId: "a", id: { not: older.id } },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true, relicId: true, sourceRarityId: true },
      });
      const firstMs = stored[0].createdAt.getTime();
      expect(stored).toEqual(entries.map(({ relicId, stars }, i) => ({
        relicId, sourceRarityId: `tier-${stars}`, createdAt: new Date(firstMs + i),
      })));
      expect(stored.at(-1)!.createdAt.getTime()).toBeLessThanOrEqual(Date.now());
      expect(added.every(e => e.id && e.sourceRarityId === `tier-${e.stars}` && e.prestige === e.stars * 100)).toBe(true);
      expect(full.entries.map(e => e.stars)).toEqual([...Array(91).fill(6), ...Array(90).fill(5)]);
      expect(full.entries[90]).toEqual(older);
      expect(added.map(e => [e.relicId, e.stars])).toEqual(
        [...entries].reverse().map(e => [e.relicId, e.stars]),
      );
      expect(await getPlayerRelicState(db, "a")).toEqual(full);
      expect(full.prestige).toMatchObject({ recorded: 600, summoner: 20600, automatic: true });
      expect(await db.prestigeLog.count({ where: { playerId: "a" } })).toBe(1);

      // Force a failure after both an individual update and a bulk insert have reached PostgreSQL.
      await db.$executeRawUnsafe(`ALTER TABLE "PrestigeLog" ADD CONSTRAINT "reject_batch_log" CHECK ("playerId" <> 'a') NOT VALID`);
      await expect(importPlayerRelics(db, "a", {
        revision: full.prestige.revision,
        entries: [
          { ...entries[90], sigLevel: 1, expectedPrestige: 625 },
          { ...entries[0], relicId: "batch-90" },
          { ...entries[0], relicId: "batch-91" },
        ],
      })).rejects.toThrow(/reject_batch_log/);
      const rolledBack = await getPlayerRelicState(db, "a");
      expect(rolledBack).toEqual(full);
      expect(await db.prestigeLog.count({ where: { playerId: "a" } })).toBe(1);

      // Simulate a second review arriving before there is room for two timestamps.
      const recent = vi.spyOn(Date, "now").mockReturnValue(stored.at(-1)!.createdAt.getTime() + 1);
      const next = await importPlayerRelics(db, "a", {
        revision: full.prestige.revision,
        entries: ["batch-90", "batch-91"].map(relicId => ({ ...entries[0], relicId })),
      }).finally(() => recent.mockRestore());
      expect(next.entries.slice(91, 93).map(e => e.relicId).sort()).toEqual(["batch-90", "batch-91"]);
      expect(next.entries.slice(93)).toEqual(full.entries.slice(91));
    }), 30000);
});
