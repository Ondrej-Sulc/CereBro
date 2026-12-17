import { beforeAll, describe, expect, it } from "vitest";
import { findQuest, loadQuestMap } from "../../../../src/data/game-quests";
import { projectQuestSource } from "./graph";
import { basePlanGuide } from "./guide-rules";
import { getLegacyBinding, legacyDefinitionDigest, type LegacyBinding } from "./legacy-bindings";
import { projectLegacyRun, type LegacyPlayerPlan } from "./legacy-progress";
import { resolveRoute } from "./route";
import type { PlanSource } from "./route-types";

let source: PlanSource;
beforeAll(async () => {
  const id = "me_necropolis_quest";
  const map = (await loadQuestMap(id))!;
  expect(map.sourceHash).toBe("c3cb045203ee79fcc1866be05c84c6286a55da1e3e5bf404676b4915b15e2753");
  source = projectQuestSource(findQuest(id)!, map);
});

const placement = {
  titania: "me_necropolis_quest:24,33:subBoss07ID",
  fantastic: "me_necropolis_quest:21,32:subBoss04ID",
  psychoA: "me_necropolis_quest:25,48:subBoss13ID",
  psychoB: "me_necropolis_quest:25,48:subBoss13ID",
  surfer: "me_necropolis_quest:20,23:subBoss14ID",
  jubilee: "me_necropolis_quest:30,33:subBoss27ID",
  sunspot: "me_necropolis_quest:29,48:subBoss39ID",
  boss: "me_necropolis_quest:27,30:finalBossID",
};

const choice = (questRouteSectionId: string, questRoutePathId: string) => ({ questRouteSectionId, questRoutePathId });
const section = (id: string, parentPathId: string | null, ...paths: string[]) =>
  ({ id, parentPathId, paths: paths.map((id, order) => ({ id, order })) });
const selection = (questEncounterId: string, revivesUsed = 2) => ({
  questEncounterId, selectedChampionId: 31, selectedChampionStars: 7,
  prefightChampionId: 8, prefightChampionStars: 6, revivesUsed,
});

function fixture() {
  const plan: LegacyPlayerPlan = {
    id: "original", playerId: "exact-profile", scopeKey: "base", questPlanId: "old-necro",
    questObjectiveId: null, questObjective: null,
    questPlan: {
      id: "old-necro", status: "VISIBLE", teamLimit: 5,
      routeSections: [
        section("side", null, "left", "right"),
        section("left1", "left", "p2", "p1"), section("left2", "left", "guardian", "p3"),
        section("right1", "right", "odin", "p4"), section("right2", "right", "mantis", "galan"),
        section("shared", "right", "s1"), section("boss", null, "end"),
      ].map((s, order) => ({ ...s, order })),
      encounters: Object.entries({
        titania: "p1", fantastic: "p2", psychoA: "p1", psychoB: "p2",
        surfer: "p3", jubilee: "p4", sunspot: "s1", boss: "end",
      }).map(([id, routePathId], index) => ({ id, routePathId, sequence: index + 1, defenderId: id.startsWith("psycho") ? 8 : null })),
    },
    routeChoices: [choice("side", "left"), choice("left1", "p1"), choice("left2", "p3"), choice("right1", "p4")],
    encounters: [
      selection("titania"), selection("psychoA", 0), selection("psychoB", 0),
      { ...selection("jubilee", 9), selectedChampionStars: null }, selection("boss", 0),
    ],
    synergyChampions: [{ championId: 45 }, { championId: 9 }],
  };
  const binding: LegacyBinding = {
    schemaVersion: 1, questPlanId: "old-necro", sourceKey: "quest:me_necropolis_quest",
    sourceVersion: source.version,
    definitionDigest: legacyDefinitionDigest(plan.questPlan),
    encounters: { ...placement },
    aliases: { [placement.psychoA]: ["psychoA", "psychoB"] },
    paths: {
      side: { left: { "27,26": "26,27" }, right: { "27,26": "28,27" } },
      left1: { p1: { "24,29": "24,30" }, p2: { "24,29": "23,30" } },
      left2: { guardian: { "24,23": "24,22" }, p3: { "24,23": "23,23" } },
      right1: { p4: { "30,29": "30,30" }, odin: { "30,29": "31,29" } },
      right2: { mantis: { "30,23": "31,23" }, galan: { "30,23": "30,22" } },
      shared: { s1: {} }, boss: { end: {} },
    },
  };
  return { binding, plan, guide: basePlanGuide(source) };
}

describe("reviewed Necropolis port with synthetic legacy IDs", () => {
  it("recreates the exact map walk and preserves inactive picks, stars, totals and owner", () => {
    const { plan, binding, guide } = fixture();
    expect(getLegacyBinding(source, [{ ref: source.ref, binding }])).toEqual(binding);
    const input = projectLegacyRun(source, binding, plan, guide);
    expect(input).toMatchObject({
      ref: source.ref, sourceVersion: source.version, scopeKey: "base",
      playerId: "exact-profile", importedFromId: "original", synergyChampionIds: [9, 45],
      choices: { "27,26": "26,27", "24,29": "24,30", "24,23": "23,23" },
      inactiveChoices: { "30,29": "30,30", "30,23": "31,23" },
      selections: {
        [placement.titania]: { counter: { championId: 31, stars: 7 }, prefight: { championId: 8, stars: 6 }, revivesUsed: 2 },
        [placement.jubilee]: { counter: { championId: 31, stars: null }, revivesUsed: 9 },
        [placement.psychoA]: { counter: { championId: 31, stars: 7 }, revivesUsed: 0 },
      },
    });
    expect(Object.keys(input.selections)).toHaveLength(4);
    expect(input.sourceDigest).toMatch(/^[a-f0-9]{64}$/);
    const route = resolveRoute(source, { choices: input.choices, strict: true });
    expect(route.pathIndex).toBe(2);
    expect(route.encounters.map(e => e.id)).toContain(placement.surfer);
    expect(route.encounters.map(e => e.id)).not.toContain(placement.jubilee);
  });

  it("applies original default paths, first recommendation, locks and objective endpoint without dropping continuation", () => {
    const { plan, binding, guide } = fixture();
    plan.scopeKey = guide.scopeKey = "objective:challenge";
    plan.questObjectiveId = "challenge";
    plan.questObjective = {
      id: "challenge", questPlanId: plan.questPlanId, isVisible: true, endpointEncounterId: "titania",
      routeChoices: [{ ...choice("side", "left"), isLocked: true }],
      routeRecommendations: [{ choices: [choice("left1", "p1")] }],
    };
    guide.rules = { required: { "27,26": "26,27" }, endEncounterId: placement.titania };
    plan.routeChoices = [];
    const input = projectLegacyRun(source, binding, plan, guide);
    expect(input.scopeKey).toBe("objective:challenge");
    expect(input.choices).toEqual({ "27,26": "26,27", "24,29": "24,30" });
    expect(input.inactiveChoices).toEqual({ "24,23": "24,22", "30,29": "31,29", "30,23": "31,23" });
    expect(input.selections[placement.boss].counter?.stars).toBe(7);
    plan.routeChoices = [choice("side", "right")];
    expect(() => projectLegacyRun(source, binding, plan, guide)).toThrow("route");
    plan.questObjective.isVisible = false;
    expect(() => projectLegacyRun(source, binding, plan, guide)).toThrow("scope");
  });

  it("hashes the original progress and relevant mappings independently of presentation and query order", () => {
    const { plan, binding, guide } = fixture();
    const digest = () => projectLegacyRun(source, binding, plan, guide).sourceDigest;
    const before = digest();
    plan.encounters.reverse();
    plan.routeChoices.reverse();
    plan.synergyChampions.reverse();
    guide.title = "Cosmetic update";
    binding.aliases![placement.psychoA].reverse();
    expect(digest()).toBe(before);
    guide.teamLimit = 1;
    expect(digest()).not.toBe(before);
    guide.teamLimit = source.teamLimit;
    plan.encounters.find(e => e.questEncounterId === "jubilee")!.revivesUsed++;
    expect(digest()).not.toBe(before);
    plan.encounters.find(e => e.questEncounterId === "jubilee")!.revivesUsed--;
    binding.paths.right2.galan = { "30,23": "31,22" };
    expect(digest()).not.toBe(before);
  });

  it("requires a reviewed decision for every active fork and leaves normal planning free", () => {
    const { plan, binding, guide } = fixture();
    plan.questPlan.routeSections = plan.questPlan.routeSections.filter(s => s.id !== "left2");
    plan.questPlan.encounters = plan.questPlan.encounters.filter(e => e.id !== "surfer");
    plan.routeChoices = plan.routeChoices.filter(c => c.questRouteSectionId !== "left2");
    delete binding.encounters.surfer;
    delete binding.paths.left2;
    binding.definitionDigest = legacyDefinitionDigest(plan.questPlan);
    expect(() => projectLegacyRun(source, binding, plan, guide)).toThrow("route");
    binding.paths.side.left["24,23"] = "23,23";
    expect(projectLegacyRun(source, binding, plan, guide).choices["24,23"]).toBe("23,23");
    expect(resolveRoute(source, { choices: { "24,23": "24,22" }, rules: guide.rules }).choices["24,23"]).toBe("24,22");
  });

  it("supports an explicitly reviewed fixed walk for a legacy linear definition", () => {
    const { plan, binding, guide } = fixture();
    plan.questPlan.routeSections = [];
    plan.questPlan.encounters = [{ id: "boss", sequence: 1, routePathId: null, defenderId: null }];
    plan.encounters = [selection("boss")];
    plan.routeChoices = [];
    binding.paths = {};
    binding.encounters = { boss: placement.boss };
    delete binding.aliases;
    binding.definitionDigest = legacyDefinitionDigest(plan.questPlan);
    binding.fixedChoices = { "27,26": "26,27", "24,29": "24,30", "24,23": "23,23" };
    expect(projectLegacyRun(source, binding, plan, guide).choices).toEqual(binding.fixedChoices);
    expect(guide.rules).toEqual({});
  });

  it("quarantines repeated positive revives even when counters and counts are identical", () => {
    const { plan, binding, guide } = fixture();
    for (const row of plan.encounters) if (row.questEncounterId.startsWith("psycho")) row.revivesUsed = 2;
    expect(() => projectLegacyRun(source, binding, plan, guide)).toThrow("collision");
  });

  it("rejects a changed sequence and refuses to bind the same placements in the wrong order", () => {
    const { plan, binding, guide } = fixture();
    const first = plan.questPlan.encounters.find(e => e.id === "titania")!;
    const later = plan.questPlan.encounters.find(e => e.id === "surfer")!;
    [first.sequence, later.sequence] = [later.sequence, first.sequence];
    expect(() => projectLegacyRun(source, binding, plan, guide)).toThrow("binding");
    binding.definitionDigest = legacyDefinitionDigest(plan.questPlan);
    expect(() => projectLegacyRun(source, binding, plan, guide)).toThrow("binding");
  });

  it("rejects differing alias values, missing copies, malformed selections and invalid scopes", () => {
    const { plan, binding, guide } = fixture();
    const run = () => projectLegacyRun(source, binding, plan, guide);
    plan.questPlan.teamLimit = null;
    expect(run).toThrow("swapModeConflict");
    plan.questPlan.teamLimit = 5;
    const alias = plan.encounters.find(row => row.questEncounterId === "psychoA")!;
    alias.prefightChampionStars = 5;
    expect(run).toThrow("collision");
    plan.encounters = plan.encounters.filter(e => e !== alias);
    expect(run).toThrow("collision");
    plan.encounters = [{ ...selection("jubilee"), selectedChampionId: null }];
    expect(run).toThrow("assignment");
    plan.encounters = [selection("foreign")];
    expect(run).toThrow("assignment");
    plan.scopeKey = "objective:missing";
    expect(run).toThrow("scope");
    plan.questPlan.status = "ARCHIVED";
    expect(run).toThrow("unavailable");
  });
});
