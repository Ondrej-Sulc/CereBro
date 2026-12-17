import type { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { basePlanGuide, enforcedRules, hasSwapModeConflict, validateGuidePick } from "./guide-rules";
import { loadBoundPlanGuides, loadPlanGuides, projectPlanGuides, type PlanGuideDefinition } from "./guides";
import { legacyDefinitionDigest, type LegacyBinding } from "./legacy-bindings";
import { projectLegacyRun, type LegacyPlayerPlan } from "./legacy-progress";
import { resolveRoute } from "./route";
import type { PlanSource } from "./route-types";

const source: PlanSource = {
  ref: { kind: "quest", questId: "local" }, key: "quest:local", version: "v1",
  title: "Test", explorerHref: "/quests/local", teamLimit: 5, start: "start", end: "end",
  nodes: {
    start: { id: "start", next: ["left", "right"], encounterIds: [] },
    left: { id: "left", next: ["shared"], encounterIds: ["map-left"] },
    right: { id: "right", next: ["shared"], encounterIds: ["map-right"] },
    shared: { id: "shared", next: ["end"], encounterIds: ["map-shared"] },
    end: { id: "end", next: [], encounterIds: ["map-end"] },
  },
  encounters: ["left", "right", "shared", "end"].map(nodeId => ({
    id: "map-" + nodeId, nodeId, kind: "fight", name: nodeId, gameId: "same-npc",
    imageUrl: null, rarity: null, boss: nodeId === "end", href: "/quests/local",
  })),
  examples: [], notices: [],
};

const limits = { minStarLevel: null, maxStarLevel: null, requiredClasses: [], requiredTags: [] };
const choice = { questRouteSectionId: "legacy-section", questRoutePathId: "legacy-right" };
const privateId = "987654321012345678";

function fixture() {
  const objective: PlanGuideDefinition["objectives"][number] = {
    ...limits, id: "immutable", slug: "challenge", title: "Challenge", shortTitle: null,
    isVisible: true, description: "Local example", imageUrl: "/icons/example.png",
    teamLimitOverride: 3, requiredTagMode: "ANY", requiredTags: [{ id: 2, name: "One" }, { id: 3, name: "Two" }],
    endpointEncounterId: "legacy-mid", routeChoices: [{ ...choice, isLocked: true }],
    routeRecommendations: [{ slug: "example", title: "Example", choices: [choice] }],
  };
  const fight: PlanGuideDefinition["encounters"][number] = {
    ...limits, id: "legacy-mid", sequence: 1, defenderId: 20, routePathId: null,
    recommendedTags: [" Slow ", "Bleed immune", "Slow", " ", privateId, "https://example.test/secret"],
    tips: "# Local heading\nExample only", videoUrl: "https://youtu.be/abcdef01234?tracking=" + privateId,
    videos: [{ videoUrl: "https://discord.com/users/" + privateId }], requiredClasses: ["TECH"],
    recommendedChampions: [{ id: 5 }], objectiveRecommendationSets: [
      { questObjectiveId: "immutable", champions: [] },
      { questObjectiveId: "hidden", champions: [{ champion: { id: 9999 }, order: 0 }] },
    ],
  };
  const quest: PlanGuideDefinition = {
    ...limits, id: "legacy-private", status: "VISIBLE", teamLimit: 8, minStarLevel: 5,
    videoUrl: "https://youtu.be/abcd1234XYZ?user=" + privateId,
    requiredTags: [{ id: 1, name: "Quest" }], bannerUrl: "https://cdn.discordapp.com/avatars/" + privateId + "/hash.png",
    encounters: [fight], routeSections: [{ id: "legacy-section", order: 0, parentPathId: null, paths: [
      { id: "legacy-left", order: 0 }, { id: "legacy-right", order: 1 },
    ] }],
    objectives: [objective, { ...objective, id: "hidden", slug: "hidden", title: "Private", isVisible: false }],
  };
  const binding: LegacyBinding = {
    schemaVersion: 1, questPlanId: quest.id, sourceKey: source.key, sourceVersion: source.version,
    definitionDigest: legacyDefinitionDigest(quest), encounters: { "legacy-mid": "map-shared" },
    paths: { "legacy-section": { "legacy-left": { start: "left" }, "legacy-right": { start: "right" } } },
  };
  return { quest, binding, objective, fight };
}

// A sparse classic map. Left is selected, Right has a private revive count and
// each opening has a distinct forced copy of the same fight before the finish.
function forkFixture() {
  const { quest, binding, objective, fight } = fixture();
  const map = structuredClone(source);
  map.nodes.shared.next = ["finish"];
  map.nodes.finish = { id: "finish", next: ["end"], encounterIds: ["map-finish"] };
  map.encounters.push({ ...map.encounters[2], id: "map-finish", nodeId: "finish" });
  fight.sequence = 5;
  binding.encounters[fight.id] = "map-finish";
  objective.routeChoices = [];
  const left = { ...choice, questRoutePathId: "legacy-left" };
  objective.routeRecommendations[0].choices = [left];
  for (const [i, side] of ["left", "right"].entries()) {
    const section = "section-" + side, path = "forced-" + side, id = "shared-" + side;
    quest.routeSections.push({ id: section, order: i + 1, parentPathId: "legacy-" + side, paths: [{ id: path, order: 0 }] });
    binding.paths[section] = { [path]: {} };
    quest.encounters.push({ ...fight, id, sequence: i === 0 ? 2 : 4, routePathId: path, defenderId: 21 });
    binding.encounters[id] = "map-shared";
  }
  binding.aliases = { "map-shared": ["shared-left", "shared-right"] };
  // The native left fight intentionally has no authored entry.
  const right = { ...fight, id: "right-only", sequence: 3, routePathId: "legacy-right", defenderId: 22 };
  quest.encounters.push(right, { ...fight, id: "after", sequence: 6, defenderId: 23 });
  binding.encounters[right.id] = "map-right";
  binding.encounters.after = "map-end";
  binding.definitionDigest = legacyDefinitionDigest(quest);
  const plan: LegacyPlayerPlan = {
    id: "original", playerId: "private-profile", questPlanId: quest.id, questPlan: quest,
    questObjectiveId: objective.id, scopeKey: "objective:" + objective.id,
    questObjective: { ...objective, questPlanId: quest.id }, routeChoices: [left], synergyChampions: [],
    encounters: [{ questEncounterId: right.id, selectedChampionId: null, selectedChampionStars: null,
      prefightChampionId: null, prefightChampionStars: null, revivesUsed: 9 }],
  };
  return { map, plan, quest, right, binding, project: () => projectPlanGuides(map, binding, quest) };
}

describe("migration across selectable branches", () => {
  it("keeps legitimate sibling sequences independent and permits native fights with no classic row", () => {
    const { map, plan, binding, project } = forkFixture();
    const guide = project()![1];
    for (const [path, total] of [["legacy-left", 0], ["legacy-right", 9]] as const) {
      plan.routeChoices[0].questRoutePathId = path;
      const input = projectLegacyRun(map, binding, plan, guide);
      const route = resolveRoute(map, { rules: guide.rules, choices: input.choices, strict: true });
      expect(route.encounters.reduce((sum, e) => sum + (input.selections[e.id]?.revivesUsed ?? 0), 0)).toBe(total);
      expect(input.selections["map-right"].revivesUsed).toBe(9);
    }
  });

  it.each([["a post-endpoint pick", 7], ["a reversed fight before the endpoint", 4]] as const)(
    "quarantines %s on a dormant branch even with a refreshed digest", (_, sequence) => {
      const { map, plan, quest, right, binding, project } = forkFixture();
      const guide = project()![1];
      if (sequence === 4) quest.encounters.find(e => e.id === "shared-right")!.sequence = 3;
      right.sequence = sequence;
      binding.definitionDigest = legacyDefinitionDigest(quest);
      const original = structuredClone(plan);
      expect(project()).toBeNull();
      expect(() => projectLegacyRun(map, binding, plan, guide)).toThrow("binding");
      expect(plan).toEqual(original);
      plan.routeChoices[0].questRoutePathId = "legacy-right";
      expect(() => projectLegacyRun(map, binding, plan, guide)).toThrow("binding");
    },
  );

  it("counts a mapped region at its first crossing even if the native walk enters another tile of it", () => {
    const { map, plan, binding, project } = forkFixture();
    map.encounters.find(e => e.id === "map-shared")!.kind = "region";
    map.nodes.finish.encounterIds.push("map-shared");
    const guide = project()![1];
    expect(projectLegacyRun(map, binding, plan, guide).selections["map-right"].revivesUsed).toBe(9);
  });

  it("checks a sparse map with millions of native walks without expanding routes", () => {
    const { map, project } = forkFixture();
    for (let i = 0; i < 24; i++) {
      const fork = "fork-" + i, a = "a-" + i, b = "b-" + i;
      map.nodes[fork] = { id: fork, next: [a, b], encounterIds: [] };
      for (const id of [a, b]) map.nodes[id] = { id, next: [map.start], encounterIds: [] };
      map.start = fork;
    }
    expect(project()?.map(g => g.scopeKey)).toEqual(["base", "objective:immutable"]);
  });

  it("rejects a later classic fight on the same native finish tile even when the full walk is ordered", () => {
    const { map, plan, binding, project } = forkFixture();
    const guide = project()![1];
    map.nodes.end.encounterIds = [];
    map.nodes.finish.encounterIds.push("map-end");
    map.encounters.find(e => e.id === "map-end")!.nodeId = "finish";
    expect(project()).toBeNull();
    expect(() => projectLegacyRun(map, binding, plan, guide)).toThrow("route");
  });
});

describe("reviewed guide projection", () => {
  it("does no database work for an unbound map and has no public demo selector", async () => {
    const findFirst = vi.fn();
    const db = { questPlan: { findFirst }, tag: { findMany: findFirst } } as unknown as Prisma.TransactionClient;
    const input = { db, demo: true, scopeKey: "preset:deathless", binding: fixture().binding };
    expect(await loadPlanGuides(source, input)).toEqual([basePlanGuide(source)]);
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("retains published rules and stable occurrence data without leaking internal rows or account URLs", () => {
    const { quest, binding } = fixture();
    const guides = projectPlanGuides(source, binding, { ...quest, ...{ creator: { discordId: privateId } } });
    expect(guides?.map(g => g.scopeKey)).toEqual(["base", "objective:immutable"]);
    expect(JSON.stringify(guides)).not.toMatch(new RegExp(privateId + "|creator|discord|legacy-|hidden|Private|9999"));
    const [base, guide] = guides!;
    expect(base.videoUrl).toBe("https://www.youtube.com/watch?v=abcd1234XYZ");
    expect(guide.videoUrl).toBe(base.videoUrl);
    expect(base).toMatchObject({ teamLimit: 5, imageUrl: null, rules: {} });
    expect(base.encounters["map-shared"]).toMatchObject({
      headline: "Local heading", tips: "Example only", counterIds: [5], recommendedTags: ["Slow", "Bleed immune"],
      videos: [{ url: "https://www.youtube.com/watch?v=abcdef01234" }],
    });
    expect(guide.encounters["map-shared"].counterIds).toEqual([]);
    expect(guide.encounters["map-shared"].recommendedTags).toEqual(["Slow", "Bleed immune"]);
    expect(guide).toMatchObject({
      teamLimit: 3, imageUrl: "/icons/example.png", rules: {
        required: { start: "right" }, recommended: { start: "right" }, endEncounterId: "map-shared",
      },
    });
    expect(resolveRoute(source, { rules: guide.rules }).encounters.map(e => e.id)).toEqual(["map-right", "map-shared"]);
    expect(() => resolveRoute(source, { rules: guide.rules, choices: { start: "left" }, strict: true })).toThrow();
    const entry = { championId: 5, stars: 6, champion: {
      id: 5, class: "TECH" as const, tags: [{ id: 1, name: "Quest" }, { id: 3, name: "Two" }], obtainable: ["6"],
    } };
    for (const isUnowned of [false, true]) {
      const pick = { ...entry, isUnowned };
      expect(validateGuidePick(guide, pick, "map-shared").valid).toBe(true);
      for (const tag of entry.champion.tags) {
        expect(validateGuidePick(guide, { ...pick, champion: { ...entry.champion, tags: [tag] } }).valid).toBe(false);
      }
      const wrongClass = { ...pick, champion: { ...entry.champion, class: "SKILL" as const } };
      expect(validateGuidePick(guide, wrongClass, "map-shared", "prefight").valid).toBe(false);
      expect(validateGuidePick(guide, wrongClass, "map-right").valid).toBe(true);
    }
  });

  it("keeps safe timestamps distinct and drops unsafe quest links without changing eligibility", () => {
    const { quest, binding, fight } = fixture();
    const before = projectPlanGuides(source, binding, quest)![0];
    quest.videoUrl = "https://discord.com/users/" + privateId;
    fight.videos.push({ videoUrl: "https://youtu.be/abcdef01234?t=95" },
      { videoUrl: "https://youtu.be/abcdef01234?t=100" }, { videoUrl: "https://youtu.be/abcdef01234?t=95" });
    const after = projectPlanGuides(source, binding, quest)![0];
    expect(after.videoUrl).toBeNull();
    expect(after.encounters["map-shared"].videos).toEqual(["", "&t=95s", "&t=100s"].map(offset => ({
      url: "https://www.youtube.com/watch?v=abcdef01234" + offset,
    })));
    expect(enforcedRules(after)).toEqual(enforcedRules(before));
  });

  it("lets a run take another route when only a suggestion is present", () => {
    const { quest, binding, objective } = fixture();
    objective.routeChoices[0].isLocked = false;
    objective.teamLimitOverride = 7;
    const guide = projectPlanGuides(source, binding, quest)![1];
    expect(guide.teamLimit).toBe(5);
    expect(resolveRoute(source, { rules: guide.rules }).choices).toEqual({ start: "right" });
    expect(resolveRoute(source, { rules: guide.rules, choices: { start: "left" }, strict: true }).choices)
      .toEqual({ start: "left" });
  });

  it("applies Unlimited Swaps only to explicit authored null limits, without overriding fixed maps or numeric objectives", () => {
    const { quest, binding, objective } = fixture();
    const unknown = { ...source, teamLimit: null, simultaneousTeamLimit: 1 };
    expect(basePlanGuide(unknown).unlimitedSwaps).not.toBe(true);
    expect(hasSwapModeConflict(source, {})).toBe(false);
    expect(hasSwapModeConflict(source, quest)).toBe(false);
    expect(projectPlanGuides(unknown, binding, quest)![0].unlimitedSwaps).not.toBe(true);
    quest.teamLimit = null;
    expect(hasSwapModeConflict(source, quest)).toBe(true);
    expect(projectPlanGuides(source, binding, quest)).toBeNull();
    expect(hasSwapModeConflict(unknown, quest)).toBe(false);
    const [base, limited] = projectPlanGuides(unknown, binding, quest)!;
    expect(base.unlimitedSwaps).toBe(true);
    expect(base.teamLimit).toBeNull();
    expect(limited.unlimitedSwaps).not.toBe(true);
    expect(limited.teamLimit).toBe(3);
    expect(enforcedRules(base)).not.toBe(enforcedRules({ ...base, unlimitedSwaps: false }));
    objective.teamLimitOverride = null;
    expect(projectPlanGuides(unknown, binding, quest)![1].unlimitedSwaps).toBe(true);
  });

  it("rejects unpublished, stale and impossible bindings before returning any content", async () => {
    const { quest, binding, objective } = fixture();
    for (const status of ["DRAFT", "ARCHIVED"] as const) {
      expect(projectPlanGuides(source, binding, { ...quest, status })).toBeNull();
    }
    const findFirst = vi.fn().mockResolvedValue(null);
    const db = { questPlan: { findFirst } } as unknown as Pick<Prisma.TransactionClient, "questPlan">;
    expect(await loadBoundPlanGuides(source, binding, db)).toBeNull();
    expect(findFirst.mock.calls[0][0].where).toEqual({ id: quest.id, status: "VISIBLE" });
    expect(projectPlanGuides(source, { ...binding, sourceVersion: "old" }, quest)).toBeNull();
    expect(projectPlanGuides(source, { ...binding, encounters: { "legacy-mid": "map-left" } }, quest)).toBeNull();
    objective.endpointEncounterId = "missing";
    expect(projectPlanGuides(source, binding, quest)).toBeNull();
    objective.endpointEncounterId = null;
    objective.routeRecommendations[0].choices = [{ ...choice, questRoutePathId: "legacy-left" }];
    expect(projectPlanGuides(source, binding, quest)).toBeNull();
  });

  it("requires equal base advice and resolves an exact locked endpoint with its own override", () => {
    const { quest, binding, objective, fight } = fixture();
    fight.routePathId = "legacy-left";
    const sibling = { ...structuredClone(fight), id: "legacy-copy", sequence: 2, routePathId: "legacy-right" };
    quest.encounters.push(sibling);
    binding.encounters[sibling.id] = "map-shared";
    binding.definitionDigest = legacyDefinitionDigest(quest);
    const project = () => projectPlanGuides(source, binding, quest);
    objective.endpointEncounterId = null;
    expect(project()).toBeNull();
    binding.aliases = { "map-shared": [fight.id, sibling.id] };
    expect(project()!.map(g => Object.keys(g.encounters))).toEqual([["map-shared"], ["map-shared"]]);
    objective.endpointEncounterId = sibling.id;
    expect(project()![1].rules.endEncounterId).toBe("map-shared");
    objective.endpointEncounterId = fight.id;
    expect(project()).toBeNull();
    objective.endpointEncounterId = sibling.id;
    for (const change of [
      { tips: "Other tip" }, { videoUrl: null }, { minStarLevel: 7 }, { recommendedChampions: [] },
      { recommendedTags: ["Different tag"] },
    ]) {
      quest.encounters[1] = { ...sibling, ...change };
      expect(project()).toBeNull();
    }
    quest.encounters[1] = sibling;
    fight.objectiveRecommendationSets = [];
    expect(project()![1].encounters["map-shared"].counterIds).toEqual([]);
    sibling.objectiveRecommendationSets[0].champions = [
      { champion: { id: 7 }, order: 0 }, { champion: { id: 6 }, order: 1 },
    ];
    expect(project()![1].encounters["map-shared"].counterIds).toEqual([7, 6]);
    objective.routeChoices[0].isLocked = false;
    expect(project()).toBeNull();
    objective.endpointEncounterId = null;
    // Same visible candidate today but one branch follows the base and another has its own override.
    sibling.objectiveRecommendationSets[0].champions = [{ champion: { id: 5 }, order: 0 }];
    expect(project()).toBeNull();
    quest.encounters[1] = { ...sibling, routePathId: fight.routePathId };
    binding.definitionDigest = legacyDefinitionDigest(quest);
    expect(project()).toBeNull();
  });
});
