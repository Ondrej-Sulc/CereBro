import type { Prisma } from "@prisma/client";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { findQuest, loadQuestMap } from "../../../../src/data/game-quests";
import {
  applyClassicSnapshots, collectClassicSnapshots, inspectClassicSnapshots, previewClassicSnapshots, revokeClassicSnapshots,
} from "../../../scripts/explorer-classic-snapshots";
import { classicSnapshotKey, decodeClassicSnapshot } from "./classic-snapshot";
import type { ClassicCounterGuide } from "./counter-stats";
import { projectQuestSource } from "./graph";
import { adviceDefinitionDigest, projectPublishedGuideAdvice, type AdviceDefinition } from "./guide-advice";
import { basePlanGuide } from "./guide-rules";
import type { PlanSource } from "./route-types";

const reviewed = vi.hoisted(() => ["hero", "villain"].map(slug => ({
  slug, questPlanId: "original-" + slug, sourceKey: "quest:me_wheelfate2025_1", sourceVersion: "",
  definitionDigest: "", scopes: { base: { placements: { old: "" } } },
})));
vi.mock("./guide-advice-bindings", () => ({ reviewedGuideAdvice: reviewed }));
// The PostgreSQL suite covers the real counter reader on both schemas.
vi.mock("./counter-stats", () => ({
  publishedClassicCounters: async (_db: unknown, _source: unknown, guides: ClassicCounterGuide[]) =>
    Object.fromEntries(guides.map(({ key, placements }, i) => [key, {
      [placements.old]: { playerCount: null, picks: [], featuredIds: [1 + i], profile: "must-not-leak" },
    }])),
}));

const catalog = [1, 2].map(id => ({ id, gameId: "stable-" + id }));
let source: PlanSource;
let quests: AdviceDefinition[];
beforeAll(async () => {
  const id = "me_wheelfate2025_1";
  source = projectQuestSource(findQuest(id)!, (await loadQuestMap(id))!);
  const fight = source.encounters[0];
  const limits = { minStarLevel: null, maxStarLevel: null, requiredClasses: [], requiredTags: [] };
  quests = reviewed.map(entry => {
    const quest: AdviceDefinition = {
      ...limits, title: "Published", status: "VISIBLE", id: entry.questPlanId, videoUrl: null, objectives: [], routeSections: [],
      encounters: [{
        ...limits, id: "old", sequence: 1, defenderId: 7, defender: { gameId: fight.gameId }, routePathId: null,
        difficulty: "NORMAL", tips: "Editorial content", videos: [], videoUrl: null, recommendedTags: [],
        recommendedChampions: [], objectiveRecommendationSets: [],
      }],
    };
    entry.sourceVersion = source.version;
    entry.definitionDigest = adviceDefinitionDigest(quest);
    entry.scopes.base.placements.old = fight.id;
    return quest;
  });
});

function database(role: "source" | "target") {
  const storage = new Map([["unrelated", "untouched"]]);
  const upsert = vi.fn(async ({ create }: { create: { key: string; value: string } }) =>
    storage.set(create.key, create.value));
  const filters = (where: { key: { in: string[] } }) => where.key.in.filter(key => storage.has(key));
  const tx = {
    $queryRaw: async () => [{ now: new Date(), safe: role === "source", ready: role === "target" }],
    champion: { findMany: async () => catalog }, questPlan: { findMany: async () => quests },
    systemConfig: {
      upsert,
      findMany: async ({ where }: { where: { key: { in: string[] } } }) =>
        filters(where).map(key => ({ key, value: storage.get(key) })),
      deleteMany: async ({ where }: { where: { key: { in: string[] } } }) =>
        ({ count: filters(where).filter(key => storage.delete(key)).length }),
    },
  } as unknown as Prisma.TransactionClient;
  return { tx, storage, upsert };
}

describe("Classic preview operator", () => {
  it("rehearses, publishes, verifies and withdraws only the bounded keys", async () => {
    const origin = database("source");
    const beta = database("target");
    const batch = await collectClassicSnapshots(origin.tx);
    expect(batch.coverage).toEqual({ maps: 1, guides: 2, fights: 2, featuredFights: 2, featuredGuides: 2, usageFights: 0 });
    expect(batch.snapshots[0].key).toBe(classicSnapshotKey(source.key));
    expect(JSON.stringify(batch)).not.toMatch(/original-|Editorial|stable-|profile|must-not-leak/);
    expect(await previewClassicSnapshots(beta.tx, batch)).toEqual(batch.coverage);
    expect(beta.upsert).not.toHaveBeenCalled();
    expect(await applyClassicSnapshots(beta.tx, batch)).toEqual(batch.coverage);
    expect(beta.upsert).toHaveBeenCalledOnce();
    expect(await inspectClassicSnapshots(beta.tx)).toEqual(batch.coverage);
    const { classic } = projectPublishedGuideAdvice(source, [basePlanGuide(source)], catalog, quests);
    const value = batch.snapshots[0].value;
    const decoded = decodeClassicSnapshot(value, source, classic, catalog)!;
    for (const [i, { key, placements }] of classic.entries()) {
      expect(decoded.variants[key][placements.old]).toEqual({
        playerCount: null, picks: [], featuredIds: [1 + i], classicSnapshotAt: decoded.capturedAt,
      });
    }
    expect(decodeClassicSnapshot(value, source, classic.slice(1), catalog)).toBeNull();
    expect(decodeClassicSnapshot(value, source, [...classic].reverse(), catalog)).toBeNull();
    expect(await revokeClassicSnapshots(beta.tx)).toBe(1);
    expect((await inspectClassicSnapshots(beta.tx)).maps).toBe(0);
    expect([...beta.storage]).toEqual([["unrelated", "untouched"]]);
    expect(origin.upsert).not.toHaveBeenCalled();
  });

  it("rejects unsafe transaction settings, unready targets and partial or foreign batches before writing", async () => {
    const origin = database("source");
    const beta = database("target");
    const batch = await collectClassicSnapshots(origin.tx);
    await expect(collectClassicSnapshots(beta.tx)).rejects.toThrow("read-only");
    await expect(applyClassicSnapshots(origin.tx, batch)).rejects.toThrow("Explorer schema");
    await expect(revokeClassicSnapshots(origin.tx)).rejects.toThrow("Explorer schema");
    const [row] = batch.snapshots;
    for (const snapshots of [[], [row, row], [{ ...row, key: "unrelated" }], [{ ...row, value: "{}" }]]) {
      await expect(applyClassicSnapshots(beta.tx, { snapshots })).rejects.toThrow();
    }
    expect(origin.upsert).not.toHaveBeenCalled();
    expect(beta.upsert).not.toHaveBeenCalled();
  });
});
