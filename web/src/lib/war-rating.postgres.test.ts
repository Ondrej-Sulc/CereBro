import { PrismaClient, type Prisma } from "@prisma/client";
import { expect, it, vi } from "vitest";
import { clearCache } from "./cache";
import { getGlobalDifficulties } from "./war-rating";

const mock = vi.hoisted(() => ({ db: null as Prisma.TransactionClient | null }));
vi.mock("@/lib/prisma", () => ({ get prisma() { return mock.db; } }));

const url = process.env.WAR_RECORDINGS_TEST_DATABASE_URL;

it.skipIf(!url)("rates assigned fights at one tier using all numbered, finished wars for eligibility", async () => {
  const target = new URL(url!);
  if (!["localhost", "127.0.0.1", "postgres"].includes(target.hostname) || !target.pathname.includes("recordings_test")) {
    throw new Error("Local recordings_test database required");
  }
  const db = new PrismaClient({ datasourceUrl: url });
  try {
    await db.$transaction(async tx => {
      mock.db = tx;
      // Shadow the global tables so other suites' wars cannot affect these averages.
      await tx.$executeRaw`CREATE TEMP TABLE "War" ON COMMIT DROP AS
        SELECT id, "allianceId", "warNumber", "warTier", status FROM public."War" WITH NO DATA`;
      await tx.$executeRaw`CREATE TEMP TABLE "WarNode" ON COMMIT DROP AS
        SELECT id, "nodeNumber" FROM public."WarNode" WITH NO DATA`;
      await tx.$executeRaw`CREATE TEMP TABLE "WarFight" ON COMMIT DROP AS
        SELECT "warId", "nodeId", "playerId", "defenderId", "attemptOfId", death FROM public."WarFight" WITH NO DATA`;
      await tx.$executeRaw`INSERT INTO "WarNode" VALUES (1, 0), (2, 42), (3, 99)`;
      await tx.$executeRaw`INSERT INTO "War" VALUES
        ('a1','a',1,1,'FINISHED'), ('a2','a',2,2,'FINISHED'), ('a3','a',3,2,'FINISHED'),
        ('a4','a',4,2,'FINISHED'), ('a5','a',5,2,'FINISHED'),
        ('a6','a',6,1,'PLANNING'), ('a7','a',NULL,1,'FINISHED'),
        ('b1','b',1,1,'FINISHED'), ('b2','b',2,1,'FINISHED'), ('b3','b',3,1,'FINISHED'),
        ('b4','b',4,1,'FINISHED'), ('b5','b',NULL,1,'FINISHED'), ('b6','b',6,1,'PLANNING')`;
      await tx.$executeRaw`INSERT INTO "WarFight" VALUES
        ('a1',1,'p',7,NULL,1), ('a1',1,'p',7,'retry',2),
        ('a1',2,'p',8,'',0), ('a1',2,'p',0,NULL,1), ('a1',2,'p',NULL,NULL,NULL),
        ('a1',3,NULL,9,NULL,10), ('a2',3,'p',9,NULL,0),
        ('a6',3,'p',9,NULL,10), ('a7',3,'p',9,NULL,10), ('b1',3,'p',9,NULL,10)`;

      // Nodes have four deaths in four assignments. Defenders have three in two.
      const ratings = await getGlobalDifficulties(1);
      expect(ratings.nodes).toEqual(new Map([[0, 13 / 11], [42, 11 / 13]]));
      expect(ratings.defenders).toEqual(new Map([[7, 12 / 11], [8, 10 / 11]]));
      expect(await getGlobalDifficulties(2)).toEqual({ nodes: new Map([[99, 1]]), defenders: new Map([[9, 1]]) });
      expect(await getGlobalDifficulties(3)).toEqual({ nodes: new Map(), defenders: new Map() });

      await tx.$executeRaw`INSERT INTO "WarFight" SELECT 'a1',2,'p',8,NULL,0 FROM generate_series(1,40)`;
      expect(await getGlobalDifficulties(1)).toBe(ratings);
      clearCache("global-difficulties-tier-1");
      expect(await getGlobalDifficulties(1)).toEqual({
        nodes: new Map([[0, 2], [42, 0.6]]),
        defenders: new Map([[7, 2], [8, 0.6]]),
      });
    });
  } finally {
    clearCache("global-difficulties-tier-", true);
    await db.$disconnect();
  }
});
