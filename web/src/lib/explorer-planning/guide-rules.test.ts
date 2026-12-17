import { describe, expect, it } from "vitest";
import { basePlanGuide, enforcedRules, findPlanGuide, validateGuidePick } from "./guide-rules";
import type { PlanSource } from "./route-types";

const source: PlanSource = {
  ref: { kind: "quest", questId: "example" }, key: "quest:example", version: "v1",
  title: "Example", explorerHref: "/quests/example", teamLimit: 5,
  start: "a", end: "b", nodes: {}, encounters: [], examples: [], notices: [],
};
const entry = {
  championId: 40, stars: 7,
  champion: { id: 40, class: "MUTANT" as const, tags: [{ id: 11, name: "Deathless" }], obtainable: ["6", "7"] },
};

describe("standalone Explorer guide", () => {
  it("uses the source cap and never silently changes an unknown run to base", () => {
    const base = basePlanGuide(source);
    expect(base).toMatchObject({ scopeKey: "base", teamLimit: 5, rules: {}, encounters: {}, demo: false });
    expect(findPlanGuide([base], null)).toBe(base);
    expect(findPlanGuide([base], "base")).toBe(base);
    for (const key of ["", "objective:private", "preset:deathless", "__proto__"]) {
      expect(findPlanGuide([base], key)).toBeNull();
    }
  });

  it("keeps hypothetical ownership explicit and checks obtainable rarity for all roles", () => {
    const guide = basePlanGuide(source);
    for (const role of ["counter", "prefight", "synergy"] as const) {
      expect(validateGuidePick(guide, entry, "a", role).valid).toBe(true);
      const unowned = { ...entry, isUnowned: true };
      expect(validateGuidePick(guide, unowned, "a", role).valid).toBe(true);
      expect(validateGuidePick(guide, { ...unowned, stars: 5 }, "a", role).valid).toBe(false);
      expect(unowned.isUnowned).toBe(true);
    }
    for (const stars of [0, -1, 7.5, 8, NaN]) {
      expect(validateGuidePick(guide, { ...entry, stars }).valid).toBe(false);
    }
    expect(validateGuidePick(guide, { ...entry, championId: 41 }).valid).toBe(false);
    expect(validateGuidePick({ ...guide, allowPrefights: false }, entry, "a", "prefight").valid).toBe(false);
  });

  it("honors the native OR-of-AND conditions without filling in missing rarities", () => {
    const guide = basePlanGuide({
      ...source,
      championRequirement: { groups: [["t7", "carina_white"], ["legendary", "carina_white"]], label: "Carina", resolved: true },
    });
    const allowed = { ...entry, champion: { ...entry.champion, gameId: "carina_white" } };
    expect(validateGuidePick(guide, entry).valid).toBe(false);
    expect(validateGuidePick(guide, allowed).valid).toBe(true);
    expect(validateGuidePick(guide, { ...allowed, stars: 6 }).valid).toBe(false);
    expect(validateGuidePick(guide, { ...allowed, stars: 5 }).valid).toBe(true);
    const tagged = basePlanGuide({
      ...source, championRequirement: { groups: [["tg_deathless", "t7"]], label: "Deathless", resolved: true },
    });
    expect(validateGuidePick(tagged, entry).valid).toBe(true);
    expect(validateGuidePick(tagged, { ...entry, stars: 6 }).valid).toBe(false);
    expect(validateGuidePick(tagged, { ...entry, champion: { ...entry.champion, tags: [] } }).valid).toBe(false);
  });

  it("honors verified tower classes and leaves ambiguous data advisory", () => {
    const tower = { ...source, ref: { kind: "tower" as const, towerId: "sample", blockNumber: 1 }, teamLimit: null };
    expect(basePlanGuide({ ...tower, heroRestrictions: "trained" }).restrictions.requiredClasses).toEqual(["SKILL"]);
    expect(basePlanGuide({ ...tower, heroRestrictions: "chemical" }).restrictions.requiredClasses).toEqual(["SCIENCE"]);
    expect(validateGuidePick(basePlanGuide({ ...tower, heroRestrictions: "tech" }), entry).valid).toBe(false);
    const unknown = basePlanGuide({ ...tower, heroRestrictions: "future", championRequirement: {
      groups: [["unknown"]], label: "Unknown", resolved: false,
    } });
    expect(unknown.teamLimit).toBeNull();
    expect(validateGuidePick(unknown, entry).valid).toBe(true);
  });

  it("does not enforce an informational simultaneous limit across a whole run with unverified swaps", () => {
    const guide = basePlanGuide({
      ...source, teamLimit: null, simultaneousTeamLimit: 1, swapCoverage: "uncaptured",
    });
    expect(guide.teamLimit).toBeNull();
    expect(guide.restrictions.teamLimit).toBeNull();
  });

  it("fingerprints effective eligibility, independent of display edits, row order and suggestions", () => {
    const guide = basePlanGuide({
      ...source, championRequirement: { groups: [["t7"], ["t6"]], label: "6★ or 7★", resolved: true },
    });
    guide.rules = { required: { b: "c", a: "b" }, endEncounterId: "finish" };
    guide.restrictions.objective = {
      requiredTagMode: "ANY", requiredTags: [{ id: 8, name: "One" }, { id: 7, name: "Two" }],
    };
    const before = structuredClone(guide);
    const signature = enforcedRules(guide);
    expect(guide).toEqual(before);
    const edited = structuredClone(guide);
    edited.title = "Renamed";
    edited.rules = { required: { a: "b", b: "c" }, recommended: { d: "e" }, endEncounterId: "finish" };
    edited.restrictions.objective!.requiredTags!.reverse();
    edited.championRequirement!.groups.reverse();
    edited.encounters.example = { headline: "Display", tips: "Example", counterIds: [1], videos: [], restrictions: {} };
    expect(enforcedRules(edited)).toBe(signature);
    for (const change of [
      { teamLimit: 2 }, { allowPrefights: false }, { championRequirement: undefined },
      { rules: { ...guide.rules, required: { a: "b" } } }, { rules: { ...guide.rules, endEncounterId: "earlier" } },
      { requiredTeam: { stars: 7, members: [{ name: "Example", gameId: "example" }] } },
      { restrictions: { objective: { ...guide.restrictions.objective, requiredTagMode: "ALL" as const } } },
      { encounters: { example: { ...edited.encounters.example, restrictions: { minStarLevel: 6 } } } },
    ]) {
      expect(enforcedRules({ ...edited, ...change })).not.toBe(signature);
    }
  });
});
