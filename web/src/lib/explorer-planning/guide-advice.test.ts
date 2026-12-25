import type { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { champions, guide, objective, source } from "../explorer-quest-runs/test-fixtures";
import { classicSnapshotKey, decodeClassicSnapshot, encodeClassicSnapshot } from "./classic-snapshot";
import {
  adviceDefinitionDigest, loadGuideAdvice, projectPublishedGuideAdvice, type AdviceBinding, type AdviceDefinition,
} from "./guide-advice";
import { catalogGuideLinks } from "./catalog-guides";
import { guideHref } from "./guide-href";
import { enforcedRules, validateGuidePick } from "./guide-rules";
import { getLegacyBinding } from "./legacy-bindings";

const entries = vi.hoisted(() => [] as AdviceBinding[]);
vi.mock("./guide-advice-bindings", () => ({ reviewedGuideAdvice: entries }));
vi.mock("./source", () => ({ loadPlanSource: async () => source }));

const preset = { ...objective, scopeKey: "preset:challenge" };
const guides = [guide, preset];
const video = "https://youtu.be/abcd1234XYZ";
const privateId = "987654321012345678";

function setup() {
  const limits = { minStarLevel: null, maxStarLevel: null, requiredClasses: [], requiredTags: [] };
  const quest: AdviceDefinition = {
    ...limits, id: "original", title: "Test | #Hero", status: "VISIBLE", videoUrl: video + "?tracking=" + privateId, routeSections: [],
    objectives: [{ id: "old-challenge", isVisible: true }],
    encounters: [{
      ...limits, id: "old-fight", sequence: 10, defenderId: 7, defender: { gameId: "repeated" }, routePathId: null,
      difficulty: "HARD", tips: "# Heading\nDo this", recommendedTags: ["Slow", " Slow ", privateId, "https://example.test/secret"],
      videoUrl: video + "?t=45", videos: [{ videoUrl: video + "?t=125" }, { videoUrl: "https://example.test" }],
      recommendedChampions: [{ id: 2 }, { id: 19 }, { id: 1 }],
      objectiveRecommendationSets: [{
        questObjectiveId: "old-challenge", champions: [{ champion: { id: 1 }, order: 2 }, { champion: { id: 3 }, order: 1 }],
      }],
    }],
  };
  const entry: AdviceBinding = {
    sourceKey: source.key, sourceVersion: source.version, questPlanId: quest.id,
    definitionDigest: adviceDefinitionDigest(quest), scopes: { base: { placements: { "old-fight": "c" } } },
  };
  entries.push(entry);
  const findMany = vi.fn(async () => [quest]);
  const query = vi.fn().mockResolvedValue([]);
  const db = { questPlan: { findMany }, $queryRaw: query } as unknown as Pick<Prisma.TransactionClient, "questPlan" | "$queryRaw">;
  const load = () => loadGuideAdvice(source, guides, champions, db);
  return { quest, fight: quest.encounters[0], entry, findMany, query, db, load };
}

describe("dated Classic fight evidence", () => {
  beforeEach(() => {
    entries.length = 0;
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_TIER", "beta");
    vi.stubEnv("RAILWAY_ENVIRONMENT_NAME", "beta");
    vi.stubEnv("RAILWAY_GIT_BRANCH", "dev");
    vi.stubEnv("NEXT_PUBLIC_APP_ENV", undefined);
    vi.stubEnv("APP_ENV", undefined);
    vi.stubEnv("VERCEL_ENV", undefined);
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  function fixture() {
    const { db, query, quest } = setup();
    const { classic } = projectPublishedGuideAdvice(source, guides, champions, [quest]);
    const key = classic[0].key;
    const now = Date.now();
    const capturedAt = new Date(now).toISOString();
    const fight = { playerCount: 6, picks: [{ championId: 1, playerCount: 4 }], featuredIds: [2] };
    const encode = (statistics = fight) =>
      encodeClassicSnapshot(source, classic, champions, capturedAt, { [key]: { c: statistics } });
    const value = encode();
    const findUnique = vi.fn().mockResolvedValue({ value });
    const client = { ...db, systemConfig: { findUnique } as unknown as Prisma.TransactionClient["systemConfig"] };
    const load = () => loadGuideAdvice(source, guides, champions, client);
    const live = (scope: string, placement: string) => [null, 3].map(champion => ({
      scope, fight: placement, champion, users: 3, featured: [key],
    }));
    query.mockResolvedValueOnce([{ scope: "base", choices: {}, classic: "original" }])
      .mockResolvedValueOnce([...live("base", "a"), ...live("base", "c"), ...live(preset.scopeKey, "c")]);
    return { load, findUnique, classic, now, key, value, fight, capturedAt, encode, quest };
  }

  it("uses a single dated population for a reviewed fight and preserves local evidence everywhere else", async () => {
    const { load, findUnique, capturedAt, fight } = fixture();
    const [base, challenge] = await load();
    expect(findUnique).toHaveBeenCalledWith({ where: { key: classicSnapshotKey(source.key) }, select: { value: true } });
    const live = { playerCount: 3, picks: [{ championId: 3, playerCount: 3 }] };
    expect(base.advice![0].counterStats).toEqual({
      c: { ...fight, classicSnapshotAt: capturedAt }, a: { ...live, featuredIds: [3] },
    });
    expect(challenge.counterStats).toEqual({ c: { ...live, featuredIds: [] } });
  });

  it.each([
    ["RAILWAY_ENVIRONMENT_NAME", "production"], ["RAILWAY_ENVIRONMENT_NAME", "staging"],
    ["RAILWAY_ENVIRONMENT_NAME", undefined], ["NEXT_PUBLIC_DEPLOYMENT_TIER", undefined],
    ["NEXT_PUBLIC_DEPLOYMENT_TIER", "production"], ["RAILWAY_GIT_BRANCH", "main"], ["APP_ENV", "production"],
  ])("never reads the snapshot in a conflicting deployment (%s = %s)", async (name, value) => {
    vi.stubEnv(name, value);
    vi.stubEnv("VERCEL_ENV", "preview");
    const { load, findUnique } = fixture();
    expect((await load())[0].advice![0].counterStats?.c).toEqual({
      playerCount: 3, picks: [{ championId: 3, playerCount: 3 }], featuredIds: [3],
    });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("requires the whole active mapping, fresh immutable capture time and exact playable game identities", () => {
    const { now, capturedAt, classic, value, key } = fixture();
    const read = (age: number) => decodeClassicSnapshot(value, source, classic, champions, now + age);
    expect(read(-1)).toBeNull();
    expect(read(72 * 3600000 - 1)?.capturedAt).toBe(capturedAt);
    expect(read(72 * 3600000)).toBeNull();
    expect(decodeClassicSnapshot(value, { ...source, version: "changed" }, classic, champions)).toBeNull();
    expect(decodeClassicSnapshot(value, { ...source, key: "quest:other" }, classic, champions)).toBeNull();
    expect(decodeClassicSnapshot(value, source, [{ ...classic[0], placements: { old: "c" } }], champions)).toBeNull();
    expect(decodeClassicSnapshot(value, source, [{ ...classic[0], definitionDigest: "new" }], champions)).toBeNull();
    expect(decodeClassicSnapshot(value, source, classic, champions.slice(1))).toBeNull();
    expect(decodeClassicSnapshot(value, source, classic, [...champions, champions[1]])).toBeNull();
    const shifted = champions.map(c => ({ ...c, id: c.id + 100 }));
    expect(decodeClassicSnapshot(value, source, classic, shifted)?.variants[key].c).toEqual({
      playerCount: 6, picks: [{ championId: 101, playerCount: 4 }], featuredIds: [102], classicSnapshotAt: capturedAt,
    });
    expect(value).not.toMatch(/original|private|test-|playerId|championId|discord|avatar|tips|owned/);
  });

  it("rejects malformed, crossed and impossible counts and never imports an empty population", async () => {
    const { encode, load, findUnique, classic, key, capturedAt, fight, value } = fixture();
    const decode = (raw: string) => decodeClassicSnapshot(raw, source, classic, champions);
    expect(() => encode({ ...fight, picks: [{ championId: 1, playerCount: 2 }] })).toThrow();
    expect(decode(encode({ ...fight, playerCount: 3 }))).toBeNull();
    expect(decode(encode({ ...fight, picks: [...fight.picks, ...fight.picks] }))).toBeNull();
    expect(decode(encode({ ...fight, featuredIds: [2, 2] }))).toBeNull();
    expect(decode(encode({ ...fight, picks: [] }))).toBeNull();
    expect(decode(encodeClassicSnapshot(source, classic, champions, capturedAt, { [key]: {} }))).toBeNull();
    expect(decode(encodeClassicSnapshot(source, classic, champions, capturedAt, { [key]: { a: fight } }))).toBeNull();
    expect(decode(value.replace('"playerCount":6', '"playerCount":9'))).toBeNull();
    expect(decode(value.replace('"featured":', '"private":"sensitive","featured":'))).toBeNull();
    findUnique.mockResolvedValueOnce({ value: "invalid" });
    expect((await load())[0].advice![0].counterStats?.c.playerCount).toBe(3);
  });
});

describe("optional classic advice in Explorer", () => {
  beforeEach(() => { entries.length = 0; });

  it("links only published, matching quest guides and rechecks them on each visit", async () => {
    const { entry, quest, db, findMany, query } = setup();
    entry.slug = "hero";
    const quests = [{ id: "variant" }, { id: "other" }];
    expect(await catalogGuideLinks(quests.slice(1), db)).toEqual(new Map());
    expect(findMany).not.toHaveBeenCalled();
    expect(await catalogGuideLinks(quests, db)).toEqual(new Map([["variant", "/quests/variant?plan=1&guide=hero"]]));
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(query).not.toHaveBeenCalled();
    quest.status = "DRAFT";
    expect(await catalogGuideLinks(quests, db)).toEqual(new Map());
    quest.status = "VISIBLE";
    entry.definitionDigest = "outdated";
    expect(await catalogGuideLinks(quests, db)).toEqual(new Map());
  });

  it("uses one route probe for a whole map without contributions, even without authored advice", async () => {
    const { load, findMany, query } = setup();
    entries.length = 0;
    expect(await load()).toEqual(guides);
    expect(findMany).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("uses one aggregate across routes and objectives and only forwards counts and playable IDs", async () => {
    const { load, query } = setup();
    const row = { scope: "base", fight: "c", users: 3, featured: [], privateId };
    query.mockResolvedValueOnce([
      { scope: "base", choices: { start: "right", right: "c" }, classic: null },
      { scope: "base", choices: { start: "left", left: "a" }, classic: null },
      { scope: preset.scopeKey, choices: { start: "right", right: "c" }, classic: null },
      { scope: "base", choices: {}, classic: "original" },
    ]).mockResolvedValueOnce([
      { ...row, champion: null, users: 4 }, { ...row, champion: 1 },
      { ...row, scope: preset.scopeKey, champion: null }, { ...row, scope: preset.scopeKey, champion: 2 },
    ]);
    const [base, challenge] = await load();
    expect(query).toHaveBeenCalledTimes(2);
    expect(base.advice![0].counterStats).toEqual({ c: {
      playerCount: 4, picks: [{ championId: 1, playerCount: 3 }], featuredIds: [],
    } });
    expect(challenge.counterStats).toEqual({ c: {
      playerCount: 3, picks: [{ championId: 2, playerCount: 3 }], featuredIds: [],
    } });
    expect(JSON.stringify([base, challenge])).not.toContain(privateId);
  });

  it("skips invalid routes and never displays partial figures when the route budget is exhausted", async () => {
    const { load, query } = setup();
    query.mockResolvedValueOnce([{ scope: "base", choices: { start: "missing" }, classic: null }]);
    expect((await load())[0].advice![0].counterStats).toBeUndefined();
    expect(query).toHaveBeenCalledTimes(1);
    query.mockResolvedValueOnce(Array.from({ length: 1025 }, () =>
      ({ scope: "base", choices: { start: "left", left: "a" }, classic: null })));
    expect((await load())[0].advice![0].counterStats).toBeUndefined();
    expect(query).toHaveBeenCalledTimes(2);
  });

  it.each(["route probe", "aggregate"])("preserves recommendations if the %s fails without logging query details", async step => {
    const { load, query } = setup();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      if (step === "aggregate") {
        query.mockResolvedValueOnce([{ scope: "base", choices: { start: "left", left: "a" }, classic: null }]);
      }
      query.mockRejectedValueOnce(new Error(privateId));
      const [base] = await load();
      expect(base.advice![0].encounters.c.counterIds).toEqual([2, 1]);
      expect(base.advice![0].counterStats).toBeUndefined();
      expect(query).toHaveBeenCalledTimes(step === "aggregate" ? 2 : 1);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(warn.mock.calls)).not.toContain(privateId);
    } finally {
      warn.mockRestore();
    }
  });

  it("uses only the reviewed occurrence, preserving native eligibility and all unreviewed scopes", async () => {
    const { load, findMany } = setup();
    const [base, challenge] = await load();
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: "VISIBLE", id: { in: ["original"] } },
    }));
    const advice = base.advice![0];
    expect(advice.title).toBe("Test | #Hero");
    expect(advice.videoUrl).toBe("https://www.youtube.com/watch?v=abcd1234XYZ");
    expect(Object.keys(advice.encounters)).toEqual(["c"]);
    expect(advice.encounters.c).toMatchObject({
      headline: "Heading", tips: "Do this", recommendedTags: ["Slow"], counterIds: [2, 1], difficulty: "HARD", restrictions: {},
    });
    expect(advice.encounters.c.videos.map(item => new URL(item.url).searchParams.get("t"))).toEqual(["45s", "125s"]);
    expect(base.encounters).toEqual({});
    expect(base.videoUrl).toBeUndefined();
    expect(challenge).toBe(preset);
    expect(enforcedRules(base)).toBe(enforcedRules(guide));
    expect(guide.encounters).toEqual({});
    expect(getLegacyBinding(source)).toBeNull();
    expect(JSON.stringify(base)).not.toMatch(/tracking|example\.test|987654321012345678|old-fight|original/);
  });

  it("resolves only explicitly paired, visible objective overrides, including an intentional empty set", async () => {
    const { load, entry, quest, fight } = setup();
    entry.scopes[preset.scopeKey] = { objectiveId: "old-challenge", placements: { "old-fight": "c" } };
    const [, challenge] = await load();
    expect(challenge.advice![0].encounters.c.counterIds).toEqual([3, 1]);
    expect(enforcedRules(challenge)).toBe(enforcedRules(preset));
    fight.objectiveRecommendationSets[0].champions = [];
    expect((await load())[1].advice![0].encounters.c.counterIds).toEqual([]);
    quest.objectives[0].isVisible = false;
    expect((await load())[1]).toBe(preset);
    quest.objectives = [];
    expect((await load())[1]).toBe(preset);
  });

  it("preserves classic team and fight context without imposing it on Explorer", async () => {
    const { load, quest, fight } = setup();
    quest.minStarLevel = 7;
    quest.requiredTags = [{ id: 8, name: "Hero" }, { id: 9, name: "https://discord.com/" + privateId }];
    fight.minStarLevel = 5;
    fight.maxStarLevel = 7;
    fight.requiredClasses = ["MUTANT"];
    fight.requiredTags = [{ id: 4, name: "Metal" }, { id: 17, name: "Size M" }];
    const [base] = await load();
    const advice = base.advice![0];
    expect(advice.restrictions).toMatchObject({
      minStarLevel: 7, requiredTagMode: "ALL", requiredTags: [{ id: 8, name: "Hero" }],
    });
    expect(advice.encounters.c.restrictions).toEqual({
      minStarLevel: 5, maxStarLevel: 7, requiredClasses: ["MUTANT"], requiredTagMode: "ALL", requiredTags: fight.requiredTags,
    });
    expect(advice.encounters.c.counterIds).toEqual([2, 1]);
    expect(enforcedRules(base)).toBe(enforcedRules(guide));
    expect(validateGuidePick(base, {
      championId: 1, stars: 4, champion: { id: 1, class: "TECH", tags: [] },
    }, "c")).toEqual({ valid: true });
    expect(JSON.stringify(base)).not.toContain(privateId);
  });

  it("reads current publication and editorial changes on each render without exposing drafts", async () => {
    const { load, quest, fight, findMany } = setup();
    const before = (await load())[0].advice![0];
    expect(before.encounters.c.tips).toBe("Do this");
    fight.tips = "Revised advice";
    const after = (await load())[0].advice![0];
    expect(after.key).toBe(before.key);
    expect(after.encounters.c.tips).toBe("Revised advice");
    quest.status = "ARCHIVED";
    expect(await load()).toEqual(guides);
    quest.status = "DRAFT";
    expect(await load()).toEqual(guides);
    findMany.mockResolvedValue([]);
    expect(await load()).toEqual(guides);
    expect(findMany).toHaveBeenCalledTimes(5);
  });

  it("batches overlapping variants without mixing their videos, counters or tips", async () => {
    const { load, entry, quest, findMany } = setup();
    entry.slug = "hero";
    const villain = structuredClone(quest);
    villain.id = "second";
    villain.title = "Test | #Villain";
    villain.videoUrl = null;
    villain.encounters[0].tips = "Villain only";
    villain.encounters[0].recommendedChampions = [{ id: 3 }];
    entries.push({ ...entry, slug: "villain", questPlanId: villain.id, definitionDigest: adviceDefinitionDigest(villain) });
    findMany.mockResolvedValue([villain, quest]);
    const [base] = await load();
    expect(findMany).toHaveBeenCalledTimes(1);
    const [first, second] = base.advice!;
    expect([first.slug, second.slug]).toEqual(["hero", "villain"]);
    expect(first.key).not.toBe(second.key);
    expect(first.title).toBe(quest.title);
    expect(first.encounters.c.counterIds).toEqual([2, 1]);
    expect(second.encounters.c.counterIds).toEqual([3]);
    expect(second.encounters.c.tips).toBe("Villain only");
    expect(second.videoUrl).toBeNull();
    findMany.mockResolvedValue([quest]);
    expect((await load())[0].advice).toEqual([first]);
  });

  it("offers a public path link only for the reviewed, recorded route", async () => {
    const { entry, db } = setup();
    const map = structuredClone(source);
    map.examples = [{ index: 13, choices: { start: "right", right: "c" } }];
    entry.slug = "hero";
    entry.pathIndex = 13;
    const display = async () => (await loadGuideAdvice(map, [guide], champions, db))[0].advice![0];
    expect((await display()).guideHref).toBe("/quests/variant?plan=1&path=13&guide=hero");
    expect(guideHref("original")).toBe((await display()).guideHref);
    expect(guideHref("unknown")).toBeNull();
    entry.pathIndex = 2;
    expect((await display()).guideHref).toBeUndefined();
    delete entry.pathIndex;
    expect(guideHref("original")).toBe("/quests/variant?plan=1&guide=hero");
    expect((await display()).guideHref).toBeUndefined();
    delete entry.slug;
    expect(guideHref("original")).toBe("/quests/variant?plan=1");
    entries.push({ ...entry, sourceKey: "quest:other" });
    expect(guideHref("original")).toBeNull();
  });

  it("keeps all unreviewed variant names and unsafe or ambiguous addresses out of links", () => {
    const { entry } = setup();
    entry.slug = "private-value";
    expect(guideHref("original")).toBeNull();
    entry.slug = "villain";
    entry.pathIndex = -1;
    expect(guideHref("original")).toBeNull();
    entry.pathIndex = 0;
    entry.sourceKey = "quest:../../example";
    expect(guideHref("original")).toBeNull();
    entry.sourceKey = source.key;
    entries.push({ ...entry, questPlanId: "another" });
    expect(guideHref("original")).toBeNull();
  });

  it("does no advice lookup for unrelated maps, out-of-date layouts and nonmatching shared scopes", async () => {
    const { load, entry, findMany, db } = setup();
    expect(await loadGuideAdvice(source, [preset], champions, db)).toEqual([preset]);
    entry.sourceVersion = "outdated";
    expect(await load()).toEqual(guides);
    entry.sourceKey = "quest:other";
    entry.sourceVersion = source.version;
    expect(await load()).toEqual(guides);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("suppresses stale topology, changed defenders, missing placements and ambiguous matches", async () => {
    const { load, fight, entry } = setup();
    fight.sequence += 1;
    expect(await load()).toEqual(guides);
    fight.sequence -= 1;
    fight.defender!.gameId = "different";
    expect(await load()).toEqual(guides);
    fight.defender!.gameId = "repeated";
    entry.scopes.base.placements["old-fight"] = "missing";
    expect(await load()).toEqual(guides);
    entry.scopes.base.placements["old-fight"] = "c";
    entries.push(structuredClone(entry));
    expect(await load()).toEqual(guides);
  });

  it("only accepts different regional defender IDs when both exact names were reviewed for that encounter", async () => {
    const { entry, db } = setup();
    const map = structuredClone(source);
    const region = map.encounters.find(fight => fight.id === "c")!;
    region.kind = "region";
    region.gameId = "ex_repeated";
    const loadRegion = () => loadGuideAdvice(map, [guide], champions, db);
    expect(await loadRegion()).toEqual([guide]);
    entry.defenderPairs = { "old-fight": ["repeated", "ex_repeated"] };
    expect((await loadRegion())[0].advice![0].encounters.c.tips).toBe("Do this");
    entry.defenderPairs = { "old-fight": ["other", "ex_repeated"] };
    expect(await loadRegion()).toEqual([guide]);
    entry.defenderPairs = { "old-fight": ["repeated", "ex_other"] };
    expect(await loadRegion()).toEqual([guide]);
  });

  it("pins a reviewed final boss to one specific classic encounter and rejects later defender edits", async () => {
    const { entry, db, fight, quest } = setup();
    const map = structuredClone(source);
    map.encounters.find(candidate => candidate.boss)!.gameId = "boss_npc";
    entry.scopes.base.placements = { "old-fight": "boss" };
    const display = () => loadGuideAdvice(map, [guide], champions, db);
    expect(await display()).toEqual([guide]);
    entry.defenderPairs = { "other-fight": ["repeated", "boss_npc"] };
    expect(await display()).toEqual([guide]);
    entry.defenderPairs = { "old-fight": ["repeated", "boss_npc"] };
    expect((await display())[0].advice![0].encounters.boss.tips).toBe("Do this");
    expect(map.encounters.find(candidate => candidate.boss)?.gameId).toBe("boss_npc");
    fight.defender!.gameId = "other";
    expect(await display()).toEqual([guide]);
    entry.definitionDigest = adviceDefinitionDigest(quest);
    expect(await display()).toEqual([guide]);
  });

  it("drops tracking URLs and private suffixes instead of advertising unsupported links", async () => {
    const { load, fight, quest } = setup();
    fight.tips = "Example https://example.test?account=unknown";
    fight.videoUrl = "https://example.test/" + privateId;
    fight.videos = [];
    fight.recommendedChampions = [];
    fight.recommendedTags = ["@owner", "https://example.test", "Slow"];
    quest.videoUrl = null;
    expect((await load())[0].advice![0]).toMatchObject({
      videoUrl: null,
      encounters: { c: { headline: null, tips: null, counterIds: [], videos: [], recommendedTags: ["Slow"] } },
    });
  });

  it("does not present hidden, unsafe, empty or conflicting advice as a published guide", async () => {
    const { load, fight, quest, entry } = setup();
    quest.title = "https://example.test/secret";
    expect(await load()).toEqual(guides);
    quest.title = "Public";
    fight.tips = "https://discord.com/users/" + privateId;
    fight.recommendedTags = [];
    fight.videos = [];
    fight.videoUrl = null;
    fight.difficulty = "NORMAL";
    fight.recommendedChampions = [{ id: 19 }];
    quest.videoUrl = null;
    expect(await load()).toEqual(guides);
    fight.tips = "Public";
    quest.encounters.push({ ...fight, id: "another-fight", sequence: 11 });
    entry.definitionDigest = adviceDefinitionDigest(quest);
    entry.scopes.base.placements["another-fight"] = "c";
    expect(await load()).toEqual(guides);
  });

  it("keeps existing full guides intact and rejects out-of-scope placements even with a matching objective", async () => {
    const { entry, db, load } = setup();
    const full = { ...guide, videoUrl: video };
    expect(await loadGuideAdvice(source, [full], champions, db)).toEqual([full]);
    entry.scopes[preset.scopeKey] = { objectiveId: "old-challenge", placements: { "old-fight": "boss" } };
    expect((await load())[1]).toBe(preset);
  });

  it("leaves the planner available when the optional advice query fails", async () => {
    const { load, findMany } = setup();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      findMany.mockRejectedValue(new Error(privateId));
      expect(await load()).toEqual(guides);
      expect(JSON.stringify(warn.mock.calls)).not.toContain(privateId);
    } finally {
      warn.mockRestore();
    }
  });
});
