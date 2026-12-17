import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { decodeState } from "../explorer-quest-runs/state";
import { saveRun } from "../explorer-quest-runs/store";
import { loadBoundPlanGuides } from "./guides";
import * as registry from "./legacy-bindings";
import { assertLocalPortDatabase, localPortUrl, portLegacyPlans, reviewLegacyPlan } from "./legacy-port";
import { isLegacyImportCurrent } from "./legacy-progress";
import { loadPlanSource } from "./source";

const connection = process.env.EXPLORER_PORT_TEST_DATABASE_URL;
const ref = { kind: "quest", questId: "me_necropolis_quest" } as const;
const titania = "me_necropolis_quest:24,33:subBoss07ID";
const jubilee = "me_necropolis_quest:30,33:subBoss27ID";
const left = { "27,26": "26,27", "24,29": "24,30", "24,23": "23,23" };
const right = { "27,26": "28,27", "30,29": "30,30", "30,23": "31,23" };

async function seed(db: PrismaClient, unlimited: boolean) {
  return db.$transaction(async tx => {
    const players = await Promise.all(["first", "second"].map(ingameName => tx.player.create({
      data: { id: ingameName, discordId: "private-fixture", ingameName, isActive: ingameName === "second" },
    })));
    const [counter, prefight, synergy] = await Promise.all(["counter", "prefight", "synergy"].map(name =>
      tx.champion.create({ data: {
        name, shortName: name, class: "TECH", obtainable: ["6", "7"], images: {}, fullAbilities: {},
      } })));
    await tx.questPlan.create({ data: {
      id: "original", title: "Not a map lookup", status: "VISIBLE", teamLimit: unlimited ? null : 5, requiredClasses: [],
      routeSections: { create: {
        id: "section", order: 0, title: "Labels deliberately reversed",
        paths: { create: [{ id: "a", order: 0, title: "Right" }, { id: "b", order: 1, title: "Left" }] },
      } },
    } });
    for (const [sequence, routePathId] of ["a", "b"].entries()) {
      await tx.questEncounter.create({ data: {
        id: "fight-" + routePathId, sequence, questPlanId: "original", routePathId, recommendedTags: [],
        requiredClasses: [], tips: "private-fixture", defenderId: counter.id,
      } });
    }
    for (const [order, id] of ["challenge", "hidden"].entries()) {
      await tx.questObjective.create({ data: {
        id, order, title: id, slug: id, questPlanId: "original", requiredClasses: [], isVisible: id !== "hidden",
        routeChoices: { create: { questRouteSectionId: "section", questRoutePathId: "b", isLocked: true } },
      } });
    }
    for (const [id, playerId, objective] of [
      ["base-run", players[0].id, null], ["second-run", players[1].id, null],
      ["objective-run", players[0].id, "challenge"], ["hidden-run", players[0].id, "hidden"],
    ] as const) {
      await tx.playerQuestPlan.create({ data: {
        id, playerId, questPlanId: "original", questObjectiveId: objective,
        scopeKey: objective ? "objective:" + objective : "base",
        routeChoices: { create: { questRouteSectionId: "section", questRoutePathId: objective ? "b" : "a" } },
        ...(!unlimited && { synergyChampions: { create: { championId: synergy.id } } }),
        encounters: { create: ["a", "b"].map(path => ({
          questEncounterId: "fight-" + path,
          selectedChampionId: counter.id, selectedChampionStars: unlimited || path === "a" ? 7 : null,
          prefightChampionId: unlimited ? counter.id : prefight.id, prefightChampionStars: unlimited ? 7 : 6,
          revivesUsed: path === "a" ? 3 : 7,
        })) },
      } });
    }
    return { counter, prefight, synergy };
  });
}

function originals(db: PrismaClient) {
  return db.playerQuestPlan.findMany({
    orderBy: { id: "asc" },
    include: { routeChoices: true, encounters: { orderBy: { id: "asc" } }, synergyChampions: true },
  });
}

describe.skipIf(!connection)("local-only PostgreSQL quest port", () => {
  let db: PrismaClient;
  beforeAll(async () => {
    const url = localPortUrl(connection);
    if (!url || process.env.NODE_ENV === "production") throw new Error("Disposable test database required.");
    db = new PrismaClient({ datasourceUrl: url });
    vi.stubEnv("DATABASE_URL", url);
    vi.stubGlobal("prisma", db);
    await assertLocalPortDatabase(db);
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await db?.$disconnect();
  });

  async function withFixture(
    unlimited: boolean,
    test: (champions: Awaited<ReturnType<typeof seed>>) => Promise<void>,
  ) {
    let seeded = false;
    try {
      if (await db.player.count() || await db.champion.count() || await db.questPlan.count() ||
          await db.playerQuestPlan.count() || await db.explorerQuestRun.count()) {
        throw new Error("Run PostgreSQL tests only on an empty disposable database.");
      }
      const champions = await seed(db, unlimited);
      seeded = true;
      await test(champions);
    } finally {
      vi.restoreAllMocks();
      if (seeded) {
        await db.explorerQuestRun.deleteMany({ where: { importedFromId: { in: ["base-run", "second-run", "objective-run"] } } });
        await db.questPlan.delete({ where: { id: "original" } });
        await db.player.deleteMany({ where: { discordId: "private-fixture", id: { in: ["first", "second"] } } });
        await db.champion.deleteMany({ where: { name: { in: ["counter", "prefight", "synergy"] } } });
      }
    }
  }

  it("previews, rolls back, serializes writers and preserves originals and later run edits", () =>
    withFixture(false, async ({ counter, prefight, synergy }) => {
      const snapshot = await originals(db);
      expect(await portLegacyPlans(db, { entries: [] })).toMatchObject({ unmapped: 4, created: 0 });
      const review = await reviewLegacyPlan(db, "original", ref);
      expect(JSON.stringify(review)).not.toMatch(/private-fixture|base-run|second-run|Not a map lookup/);
      const { entry } = review;
      entry.binding.encounters = { "fight-a": titania, "fight-b": jubilee };
      entry.binding.paths = { section: { a: left, b: right } };
      const entries = [entry];
      const colliding = structuredClone(entry);
      const boss = "me_necropolis_quest:27,30:finalBossID";
      colliding.binding.encounters = { "fight-a": boss, "fight-b": boss };
      expect(await portLegacyPlans(db, { entries: [colliding] })).toMatchObject({ collision: 3, ready: 0 });
      colliding.binding.aliases = { [boss]: ["fight-a", "fight-b"] };
      // The guide is identical, but each player still has different picks on these branches.
      expect(await portLegacyPlans(db, { entries: [colliding], apply: true })).toMatchObject({ collision: 3, created: 0 });
      const preview = await portLegacyPlans(db, { entries });
      expect(preview).toMatchObject({ mode: "preview", scanned: 4, ready: 3, created: 0, scope: 1 });
      expect(JSON.stringify(preview)).not.toMatch(/private-fixture|base-run|second-run|objective-run|original/);
      expect(await db.explorerQuestRun.count()).toBe(0);
      expect(await originals(db)).toEqual(snapshot);

      // Simulate an editor already holding the parent lock. Observe the actual
      // blocked backend and verify that the importer did not lock players first.
      const race = await db.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "QuestPlan" WHERE id = 'original' FOR UPDATE`;
        await tx.questPlan.update({ where: { id: "original" }, data: { status: "ARCHIVED" } });
        const job = portLegacyPlans(db, { entries, apply: true });
        let waiting = false;
        for (let i = 0; i < 200 && !waiting; i++) {
          const [locks] = await tx.$queryRaw<{ blocked: boolean }[]>`
            SELECT EXISTS (SELECT 1 FROM pg_locks
              WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))) AS blocked
              FROM pg_sleep(0.01)`;
          waiting = locks.blocked;
        }
        if (waiting) await tx.$queryRaw`SELECT id FROM "PlayerQuestPlan" WHERE "questPlanId" = 'original' FOR UPDATE NOWAIT`;
        return { job, waiting };
      });
      expect(await race.job).toMatchObject({ created: 0, unavailable: 4 });
      expect(race.waiting).toBe(true);
      await expect(reviewLegacyPlan(db, "original", ref)).rejects.toThrow("unavailable");
      await db.questPlan.update({ where: { id: "original" }, data: { status: "VISIBLE" } });

      // Make PostgreSQL reject the transaction at COMMIT, after a real insert.
      await db.$executeRaw`CREATE FUNCTION fail_port_test() RETURNS TRIGGER AS $$
        BEGIN RAISE EXCEPTION 'intentional rollback'; END; $$ LANGUAGE plpgsql`;
      try {
        await db.$executeRaw`CREATE CONSTRAINT TRIGGER fail_port_test AFTER INSERT ON "ExplorerQuestRun"
          DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_port_test()`;
        await expect(portLegacyPlans(db, { entries, apply: true })).rejects.toThrow();
      } finally {
        await db.$executeRaw`DROP TRIGGER IF EXISTS fail_port_test ON "ExplorerQuestRun"`;
        await db.$executeRaw`DROP FUNCTION fail_port_test()`;
      }
      expect(await db.explorerQuestRun.count()).toBe(0);
      expect(await originals(db)).toEqual(snapshot);

      const [first, second] = await Promise.all([1, 2].map(() => portLegacyPlans(db, { entries, apply: true })));
      expect(first.created + second.created).toBe(3);
      expect(first.unchanged + second.unchanged).toBe(3);
      expect(await db.explorerQuestRun.count()).toBe(3);
      const base = await db.explorerQuestRun.findUniqueOrThrow({ where: { importedFromId: "base-run" } });
      const challenge = await db.explorerQuestRun.findUniqueOrThrow({ where: { importedFromId: "objective-run" } });
      expect(base).toMatchObject({ playerId: "first", sourceRef: ref, scopeKey: "base", sourceVersion: entry.binding.sourceVersion });
      expect(base.sourceDigest).toMatch(/^[a-f0-9]{64}$/);
      expect(challenge).toMatchObject({ playerId: "first", scopeKey: "objective:challenge", shareToken: null });
      expect(decodeState(challenge.state).choices).toEqual(right);
      expect(decodeState(base.state)).toMatchObject({
        choices: left, synergyChampionIds: [synergy.id],
        selections: {
          [titania]: { counter: { championId: counter.id, stars: 7 }, prefight: { championId: prefight.id, stars: 6 }, revivesUsed: 3 },
          [jubilee]: { counter: { championId: counter.id, stars: null }, revivesUsed: 7 },
        },
      });
      const edited = await db.explorerQuestRun.update({
        where: { id: base.id }, data: { title: "Edited", revision: { increment: 1 }, shareToken: null },
      });
      expect(await portLegacyPlans(db, { entries, apply: true })).toMatchObject({ unchanged: 3, created: 0, scope: 1 });
      const source = (await loadPlanSource(ref))!;
      const guides = (await loadBoundPlanGuides(source, entry.binding, db))!;
      const current = () => isLegacyImportCurrent(db, "base-run", base.sourceDigest, source, entry.binding, guides[0]);
      expect(await current()).toBe(true);
      entry.binding.paths.section.a = { ...left, "24,23": "24,22" };
      expect(await current()).toBe(false);
      expect(await portLegacyPlans(db, { entries, apply: true })).toMatchObject({ conflict: 3, created: 0 });
      entry.binding.sourceVersion = "outdated";
      expect(await portLegacyPlans(db, { entries })).toMatchObject({ stale: 3, created: 0 });
      expect(await db.explorerQuestRun.findUnique({ where: { id: base.id } })).toEqual(edited);
      expect(await originals(db)).toEqual(snapshot);
    }), 60_000);

  it("ports an exact hard-locked shared endpoint without merging conflicting base progress", () =>
    withFixture(false, async ({ counter }) => {
      for (const [i, parent] of ["a", "b"].entries()) {
        await db.questRouteSection.create({ data: {
          id: "shared-" + parent, title: "Shared", order: i + 1, questPlanId: "original", parentPathId: parent,
          paths: { create: { id: "forced-" + parent, title: "Corridor", order: 0 } },
        } });
        await db.questEncounter.update({ where: { id: "fight-" + parent }, data: {
          routePathId: "forced-" + parent, recommendedChampions: { connect: { id: counter.id } },
        } });
      }
      await db.questObjective.update({ where: { id: "challenge" }, data: {
        endpointEncounterId: "fight-b", encounterRecommendationSets: { create: { questEncounterId: "fight-b" } },
      } });
      await db.playerQuestEncounter.deleteMany({ where: { playerQuestPlanId: "objective-run", questEncounterId: "fight-a" } });
      const snapshot = await originals(db);
      const { entry } = await reviewLegacyPlan(db, "original", ref);
      const boss = "me_necropolis_quest:27,30:finalBossID";
      entry.binding.encounters = { "fight-a": boss, "fight-b": boss };
      entry.binding.aliases = { [boss]: ["fight-a", "fight-b"] };
      entry.binding.paths.section = { a: left, b: right };
      const source = (await loadPlanSource(ref))!;
      const [base, challenge] = (await loadBoundPlanGuides(source, entry.binding, db))!;
      expect(base.encounters[boss].counterIds).toEqual([counter.id]);
      expect(challenge.encounters[boss].counterIds).toEqual([]);
      const entries = [entry];
      expect(await portLegacyPlans(db, { entries })).toMatchObject({ ready: 1, collision: 2, scope: 1 });
      expect(await portLegacyPlans(db, { entries, apply: true })).toMatchObject({ created: 1, collision: 2, scope: 1 });
      const copy = await db.explorerQuestRun.findUniqueOrThrow({ where: { importedFromId: "objective-run" } });
      expect(copy.shareToken).toBeNull();
      expect(decodeState(copy.state)).toMatchObject({
        choices: right, selections: { [boss]: { counter: { championId: counter.id, stars: null }, revivesUsed: 7 } },
      });
      expect(await isLegacyImportCurrent(db, "objective-run", copy.sourceDigest, source, entry.binding, challenge)).toBe(true);
      expect(await portLegacyPlans(db, { entries, apply: true })).toMatchObject({ unchanged: 1, created: 0, collision: 2 });
      expect(await originals(db)).toEqual(snapshot);
    }), 60_000);

  it("ports Unlimited Swaps to the Crucible and keeps a same-rarity self-prefight on revive edits", () =>
    withFixture(true, async ({ counter }) => {
      const snapshot = await originals(db);
      const fixed = await reviewLegacyPlan(db, "original", ref);
      fixed.entry.binding.encounters = { "fight-a": titania, "fight-b": jubilee };
      fixed.entry.binding.paths = { section: { a: left, b: right } };
      expect(await portLegacyPlans(db, { entries: [fixed.entry], apply: true }))
        .toMatchObject({ swapModeConflict: 3, created: 0 });

      const crucible = { kind: "quest", questId: "me_crucible_ch01_q01" } as const;
      const yondu = "me_crucible_ch01_q01:27,27:subBoss01ID";
      const darkhawk = "me_crucible_ch01_q01:27,33:subBoss51ID";
      const secondFight = "me_crucible_ch01_q01:30,21:subBoss02ID";
      const { entry } = await reviewLegacyPlan(db, "original", crucible);
      entry.binding.encounters = { "fight-a": yondu, "fight-b": darkhawk };
      entry.binding.paths = { section: { a: { "30,30": "29,29" }, b: { "30,30": "29,31" } } };
      const source = (await loadPlanSource(crucible))!;
      expect(source.teamLimit).toBeNull();
      expect((await loadBoundPlanGuides(source, entry.binding, db))?.[0].unlimitedSwaps).toBe(true);
      const entries = [entry];
      // Only replace the empty installation registry. The normal owner save path
      // must re-read the real definition and verify the imported digest.
      const resolve = registry.getLegacyBinding;
      vi.spyOn(registry, "getLegacyBinding").mockImplementation((target, installed = entries) => resolve(target, installed));
      expect(await portLegacyPlans(db, { entries, apply: true })).toMatchObject({ created: 3, scope: 1 });
      const base = await db.explorerQuestRun.findUniqueOrThrow({ where: { importedFromId: "base-run" } });
      const progress = decodeState(base.state);
      const pick = { championId: counter.id, stars: 7 };
      expect(progress.selections[yondu]).toEqual({ counter: pick, prefight: pick, revivesUsed: 3 });
      expect(progress.selections[darkhawk]).toEqual({ counter: pick, prefight: pick, revivesUsed: 7 });
      progress.selections[yondu].revivesUsed = 4;
      const input = {
        ...progress, id: base.id, profileId: base.playerId, revision: base.revision, ref: crucible,
        scopeKey: base.scopeKey, sourceVersion: base.sourceVersion, title: base.title,
      };
      const edited = await saveRun(db, base.playerId, input);
      expect(edited.selections).toEqual(progress.selections);
      await expect(saveRun(db, base.playerId, {
        ...input, revision: edited.revision, selections: {
          ...edited.selections, [secondFight]: { counter: pick, prefight: null, revivesUsed: 0 },
        },
      })).rejects.toMatchObject({ code: "invalid" });
      expect(await portLegacyPlans(db, { entries, apply: true })).toMatchObject({ unchanged: 3, created: 0 });
      expect(await originals(db)).toEqual(snapshot);
    }), 60_000);
});
