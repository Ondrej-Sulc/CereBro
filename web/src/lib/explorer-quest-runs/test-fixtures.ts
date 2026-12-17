import { basePlanGuide } from "../explorer-planning/guide-rules";
import type { PlanSource } from "../explorer-planning/route-types";
import type { RunChampion, RunProgress, SaveRunInput } from "./types";

export const source: PlanSource = {
  ref: { kind: "quest", questId: "variant" }, key: "quest:variant",
  version: "fixture-v1", teamLimit: 2, title: "Test", explorerHref: "/quests/variant",
  start: "start", end: "boss", examples: [], notices: [],
  nodes: {
    start: { id: "start", next: ["left", "right"], encounterIds: [] },
    left: { id: "left", next: ["a", "b"], encounterIds: [] },
    right: { id: "right", next: ["c", "d"], encounterIds: [] },
    ...Object.fromEntries(["a", "b", "c", "d", "boss"].map(id =>
      [id, { id, next: id === "boss" ? [] : ["boss"], encounterIds: [id] }])),
  },
  encounters: ["a", "b", "c", "d", "boss"].map(id => ({
    id, nodeId: id, kind: "fight", name: "Repeated", gameId: "repeated", href: "/fixture",
    imageUrl: null, rarity: null, boss: id === "boss",
  })),
};

export const guide = basePlanGuide(source);
export const objective = {
  ...guide, scopeKey: "objective:challenge", title: "Challenge", slug: "challenge",
  rules: { required: { start: "right" }, recommended: { right: "d" }, endEncounterId: "c" },
  restrictions: { requiredClasses: ["TECH" as const] }, teamLimit: 1,
};
export const champions: RunChampion[] = [1, 2, 3].map(id => ({
  id, gameId: "test-" + id, slug: null, imageUrl: null, class: id === 1 ? "TECH" : "MUTANT",
  name: "Champion " + id, tags: [], tagRefs: [], obtainable: [5, 6],
  owned: id === 1 ? [{ stars: 7, rank: 2 }] : [],
}));

export const progress: RunProgress = {
  choices: { start: "left", left: "a" }, inactiveChoices: { right: "d" },
  selections: {
    a: { counter: { championId: 1, stars: 7 }, prefight: { championId: 2, stars: 6 }, revivesUsed: 2 },
    d: { counter: { championId: 3, stars: 5 }, prefight: null, revivesUsed: 7 },
  },
  synergyChampionIds: [],
};

export const draft: SaveRunInput = {
  ...progress, profileId: "player", ref: source.ref, sourceVersion: source.version,
  scopeKey: "base", title: "Saturday’s route 🎯",
};
