import { beforeAll, describe, expect, it } from "vitest";
import { findQuest, loadQuestMap } from "../../../../src/data/game-quests";
import { projectQuestSource } from "./graph";
import { projectPlanGuides, type PlanGuideDefinition } from "./guides";
import { isLegacyBindingCurrent, legacyDefinitionDigest, type LegacyBinding } from "./legacy-bindings";
import { projectLegacyRun, type LegacyPlayerPlan } from "./legacy-progress";
import { resolveRoute } from "./route";
import type { PlanSource } from "./route-types";

let source: PlanSource;
beforeAll(async () => {
  const id = "me_necropolis_quest";
  source = projectQuestSource(findQuest(id)!, (await loadQuestMap(id))!);
});

const psycho = "me_necropolis_quest:25,48:subBoss13ID";
const sunspot = "me_necropolis_quest:29,48:subBoss39ID";
const boss = "me_necropolis_quest:27,30:finalBossID";
const limits = { minStarLevel: null, maxStarLevel: null, requiredClasses: [], requiredTags: [] };
const lock = (questRouteSectionId: string, questRoutePathId: string) =>
  ({ questRouteSectionId, questRoutePathId, isLocked: true });
const pick = (questEncounterId: string) => ({
  questEncounterId, selectedChampionId: 7, selectedChampionStars: 6,
  prefightChampionId: null, prefightChampionStars: null, revivesUsed: 2,
});

// Synthetic definition in the shape addressed by the classic seed. Each path
// has a separate, forced shared section. IDs never come from a published draft.
function fixture(side: "left" | "right" = "left", path = "p1") {
  const endpointEncounterId = "copy-" + path;
  const routeChoices = [lock("side", side), lock(side + "-first", path)];
  const objective: PlanGuideDefinition["objectives"][number] = {
    ...limits, id: "challenge", isVisible: true, title: "Test", shortTitle: null, description: null,
    imageUrl: null, slug: "challenge", endpointEncounterId, teamLimitOverride: null, requiredTagMode: "ALL",
    routeChoices, routeRecommendations: [{ slug: "suggestion", title: "Try this route", choices: structuredClone(routeChoices) }],
  };
  const paths: LegacyBinding["paths"] = {
    side: { left: { "27,26": "26,27" }, right: { "27,26": "28,27" } },
    "left-first": { p1: { "24,29": "24,30" }, p2: { "24,29": "23,30" }, p3: { "24,29": "23,29" } },
    "right-first": { p4: { "30,29": "30,30" }, p5: { "30,29": "31,30" }, p6: { "30,29": "31,29" } },
    "left-last": { guardian: { "24,23": "24,22" } },
    "right-last": { mantis: { "30,23": "31,23" } },
  };
  const sections: PlanGuideDefinition["routeSections"] = Object.keys(paths).map((id, order) => ({
    id, order, parentPathId: id === "side" ? null : id.split("-")[0],
    paths: Object.keys(paths[id]).map((id, order) => ({ id, order })),
  }));
  const encounters: PlanGuideDefinition["encounters"] = [];
  const aliases: Record<string, string[]> = { [psycho]: [], [sunspot]: [] };
  const placements: Record<string, string> = { boss };
  for (const [i, parent] of ["p1", "p2", "p3", "p4", "p5", "p6"].entries()) {
    const id = "copy-" + parent, routePathId = "shared-" + parent;
    const placement = i < 3 ? psycho : sunspot;
    placements[id] = placement;
    aliases[placement].push(id);
    sections.push({ id: parent, order: sections.length, parentPathId: parent, paths: [{ id: routePathId, order: 0 }] });
    paths[parent] = { [routePathId]: {} };
    encounters.push({
      ...limits, id, sequence: i + 1, routePathId, defenderId: i < 3 ? 10 : 11, tips: "Shared fight",
      videoUrl: null, videos: [], recommendedTags: ["Slow"], recommendedChampions: [{ id: 8 }],
      objectiveRecommendationSets: id === endpointEncounterId ? [{ questObjectiveId: objective.id, champions: [] }] : [],
    });
  }
  encounters.push({ ...encounters[1], id: "boss", sequence: 7, routePathId: null, defenderId: 12, tips: null });
  const quest: PlanGuideDefinition = {
    ...limits, id: "prior", status: "VISIBLE", teamLimit: 5, bannerUrl: null, videoUrl: null, routeSections: sections,
    encounters, objectives: [objective],
  };
  const binding: LegacyBinding = {
    schemaVersion: 1, questPlanId: quest.id, sourceKey: source.key, sourceVersion: source.version,
    definitionDigest: legacyDefinitionDigest(quest), encounters: placements, paths, aliases,
  };
  const plan: LegacyPlayerPlan = {
    id: "run", playerId: "owner", questPlanId: quest.id, questPlan: quest, scopeKey: "objective:challenge",
    questObjectiveId: objective.id, questObjective: { ...objective, questPlanId: quest.id }, routeChoices: [],
    encounters: [pick(endpointEncounterId), pick("boss")], synergyChampions: [],
  };
  return { quest, binding, plan, objective, project: () => projectPlanGuides(source, binding, quest) };
}

describe("forced legacy corridors on the Necropolis graph", () => {
  it.each([
    ["left", "p1", psycho, "ex_titania"], ["left", "p3", psycho, "ex_sauron"],
    ["right", "p4", sunspot, "ex_jubilee"], ["right", "p6", sunspot, "ex_odin"],
  ] as const)("uses the exact locked %s %s occurrence and keeps the continuation private", (side, path, finish, start) => {
    const { plan, binding, project } = fixture(side, path);
    const [base, guide] = project()!;
    expect(base.encounters[finish].counterIds).toEqual([8]);
    expect(guide.encounters[finish]).toMatchObject({ tips: "Shared fight", recommendedTags: ["Slow"], counterIds: [] });
    const input = projectLegacyRun(source, binding, plan, guide);
    const walk = resolveRoute(source, { choices: input.choices, strict: true, rules: guide.rules });
    expect(walk.encounters).toHaveLength(7);
    expect(walk.encounters[0].gameId).toBe(start);
    expect(walk.encounters.at(-1)?.id).toBe(finish);
    expect(input.selections[finish]).toMatchObject({ counter: { championId: 7, stars: 6 }, revivesUsed: 2 });
    expect(input.selections[boss].revivesUsed).toBe(2);
    expect(input.inactiveChoices).toMatchObject({ "24,23": "24,22", "30,23": "31,23" });
    expect(walk.encounters.some(e => e.id === boss)).toBe(false);
  });

  it("requires hard locks on the whole ancestry even if the native direction, suggestion or default matches", () => {
    for (const index of [0, 1]) {
      const { project, objective, plan, binding } = fixture();
      const guide = project()![1];
      objective.routeChoices[index].isLocked = false;
      expect(project()).toBeNull();
      expect(() => projectLegacyRun(source, binding, plan, guide)).toThrow("route");
    }
    const { project, objective } = fixture();
    objective.endpointEncounterId = "copy-p3";
    expect(project()).toBeNull();
  });

  it("pins published and player reads to authored sequence, without trusting database result order", () => {
    const { project, binding, plan, quest } = fixture();
    const before = project()!;
    quest.encounters.reverse();
    expect(project()).toEqual(before);
    const [bossRow] = quest.encounters;
    bossRow.sequence = 0;
    expect(project()).toBeNull();
    expect(() => projectLegacyRun(source, binding, plan, before[1])).toThrow("binding");
    // Reviewing the new digest cannot make a reordered continuation match the actual walk.
    binding.definitionDigest = legacyDefinitionDigest(quest);
    expect(project()).toBeNull();
    expect(() => projectLegacyRun(source, binding, plan, before[1])).toThrow("binding");
  });

  it("rejects a shared placement which also appears outside the parent branch", () => {
    const { binding, quest, project } = fixture();
    delete binding.encounters.boss;
    quest.encounters = quest.encounters.filter(e => e.id !== "boss");
    binding.aliases![boss] = binding.aliases![psycho];
    delete binding.aliases![psycho];
    for (const id of binding.aliases![boss]) binding.encounters[id] = boss;
    binding.definitionDigest = legacyDefinitionDigest(quest);
    expect(isLegacyBindingCurrent(binding, quest)).toBe(true);
    // The final boss is reachable on the right, despite all copies living under Left.
    expect(isLegacyBindingCurrent(binding, quest, source)).toBe(false);
    expect(project()).toBeNull();
  });

  it("rejects incomplete coverage, a real junction hidden under a forced path, divergent defenders or a fight on the wrong side", () => {
    const { binding, quest } = fixture();
    const valid = () => isLegacyBindingCurrent(binding, quest, source);
    expect(valid()).toBe(true);
    binding.paths.p1["shared-p1"] = { "24,23": "24,22" };
    expect(valid()).toBe(false);
    binding.paths.p1["shared-p1"] = {};
    for (const defenderId of [null, 11]) {
      quest.encounters[0].defenderId = defenderId;
      binding.definitionDigest = legacyDefinitionDigest(quest);
      expect(valid()).toBe(false);
    }
    quest.encounters[0].defenderId = 10;
    binding.definitionDigest = legacyDefinitionDigest(quest);
    const original = binding.encounters["copy-p1"];
    const swap = "me_necropolis_quest:30,33:subBoss27ID";
    binding.aliases![swap] = binding.aliases![original];
    delete binding.aliases![original];
    for (const id of binding.aliases![swap]) binding.encounters[id] = swap;
    expect(valid()).toBe(false);
    binding.aliases![psycho] = binding.aliases![swap].slice(0, 2);
    delete binding.aliases![swap];
    for (const id of binding.aliases![psycho]) binding.encounters[id] = psycho;
    delete binding.encounters["copy-p3"];
    quest.encounters.splice(2, 1);
    binding.definitionDigest = legacyDefinitionDigest(quest);
    expect(valid()).toBe(false);
  });

  it("hashes retained empty rows and quarantines any inactive pick or revive on a locked alias", () => {
    const { project, binding, plan } = fixture();
    const guide = project()![1];
    const imported = () => projectLegacyRun(source, binding, plan, guide);
    const original = imported();
    const empty = { ...pick("copy-p2"), selectedChampionId: null, selectedChampionStars: null, revivesUsed: 0 };
    plan.encounters.push(empty);
    expect(imported().selections).toEqual(original.selections);
    expect(imported().sourceDigest).not.toBe(original.sourceDigest);
    empty.revivesUsed = 1;
    expect(imported).toThrow("collision");
    plan.encounters[2] = { ...pick("copy-p2"), revivesUsed: 0 };
    expect(imported).toThrow("collision");
    plan.encounters.splice(0, 1);
    expect(imported).toThrow("collision");
  });
});
