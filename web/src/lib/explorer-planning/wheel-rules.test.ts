import { describe, expect, it } from "vitest";
import { findQuest, loadQuestMap } from "@cerebro/core/data/game-quests";
import { loadQuestSpawnRegions } from "@cerebro/core/data/game-quests/spawn-regions";
import { pickCandidates } from "../../components/game-quests/planning/pick-candidates";
import { startDraft } from "../../components/game-quests/planning/run-draft";
import { toRunRosterEntry } from "../explorer-quest-runs/champion";
import { ruleDigest } from "../explorer-quest-runs/records";
import type { RunChampion, RunProgress } from "../explorer-quest-runs/types";
import { validateRunProgress } from "../explorer-quest-runs/validation";
import { projectQuestSource } from "./graph";
import { basePlanGuide, effectiveTeamLimit, validateGuidePick } from "./guide-rules";
import type { GuideAdvice } from "./guide-types";
import { loadPlanGuides } from "./guides";
import { resolveRoute } from "./route";
import { isWheelLayout, wheelFightRequirement, wheelPickError } from "./wheel-rules";

// Independently exercise the catalog spellings in actual route order, including each final boss.
const chapters = [
  { chapter: 1, tags: [
    ["2024"], ["2021"], ["Size: M", "Metal"], ["Psychic Shielding"], ["10 Year Challenge"],
    ["Villain", "Offensive: Damage Over Time"], ["2022"], ["2019"], ["Spider-Verse Heroes"],
    ["Size: M", "Offensive: Damage Over Time"], ["Control: Denial"], ["Size: S", "Metal"], ["X-Force"],
  ] },
  { chapter: 2, tags: [
    ["Size: M", "Defensive: Utility"], ["Size: S", "Defensive: Utility"], ["Size: S", "Offensive: Burst"],
    ["Avengers", "Male"], ["2016"], ["Size: L", "Offensive: Burst"], ["Thunderbolts"], ["X-Men", "Size: M"],
    ["Gamma"], ["Size: M", "Offensive: Burst"], ["Mercenary"], ["X-Men"], ["Guardians of the Galaxy"],
  ] },
  { chapter: 3, tags: [
    ["2014"], ["Size: L", "Defensive: Tank"], ["Size: L", "Offensive: Raw Damage"], ["Mighty Avengers"],
    ["2017"], ["Size: S", "Offensive: Raw Damage"], ["2018"], ["2025"], ["2015"], ["2023"], ["Wakandan"],
    ["Size: L", "Offensive: Damage Over Time"], ["Dimensional Being"],
  ] },
];

async function wheel(chapter: number) {
  const id = "me_wheelfate2025_" + chapter;
  const quest = findQuest(id);
  const map = await loadQuestMap(id);
  if (!quest || !map) throw new Error("Missing registered quest");
  return projectQuestSource(quest, map, {}, await loadQuestSpawnRegions(map));
}

function champion(id: number, tags: string[], owned = true): RunChampion {
  return {
    id, gameId: "champion-" + id, name: "Champion " + id, slug: null, imageUrl: null, class: "TECH",
    tags, tagRefs: tags.map((name, i) => ({ id: id * 100 + i, name })),
    obtainable: [6, 7], owned: owned ? [{ stars: 7, rank: 2 }] : [],
  };
}

function selection(championId: number, stars = 7) {
  return { counter: { championId, stars }, prefight: null, revivesUsed: 0 };
}

describe("Wheel of Fate fight requirements", () => {
  it.each(chapters)("checks every placement in chapter $chapter without a run-wide cap", async ({ chapter, tags }) => {
    const source = await wheel(chapter);
    const [guide] = await loadPlanGuides(source);
    const route = resolveRoute(source);
    expect(isWheelLayout(source)).toBe(true);
    expect(guide.teamLimit).toBeNull();
    expect(guide.advice).toBeUndefined();
    expect(Object.keys(guide.wheelRules ?? {})).toHaveLength(13);
    expect(route.encounters).toHaveLength(tags.length);
    const progress: RunProgress = { choices: route.choices, inactiveChoices: {}, selections: {}, synergyChampionIds: [] };
    const catalog = route.encounters.map(({ id }, index) => {
      const required = tags[index];
      expect([...(guide.wheelRules?.[id] ?? [])].sort()).toEqual([...required].sort());
      const fighter = champion(index + 1, required, index % 2 === 0);
      progress.selections[id] = selection(fighter.id);
      expect(validateGuidePick(guide, toRunRosterEntry(fighter, 7), id)).toEqual({ valid: true });
      expect(validateGuidePick(guide, toRunRosterEntry(fighter, 6), id).valid).toBe(false);
      for (const omitted of required) {
        const partial = champion(index + 1, required.filter(name => name !== omitted));
        expect(validateGuidePick(guide, toRunRosterEntry(partial, 7), id)).toEqual({
          valid: false, reason: `Missing the ${omitted.replaceAll(":", "")} tag.`,
        });
      }
      return fighter;
    });
    expect(validateRunProgress(source, guide, progress, catalog)).toEqual(progress);
    expect(ruleDigest(source, guide, route)).toBe(ruleDigest(source, { ...guide, wheelRules: undefined }, route));
  });

  it("explains only what a copy lacks and keeps the full Lady Deathstrike requirement in the heading", async () => {
    const source = await wheel(1);
    const guide = basePlanGuide(source);
    const fight = resolveRoute(source).encounters[2].id;
    const reason = (tags: string[], stars = 7) =>
      wheelPickError(guide, toRunRosterEntry(champion(1, tags), stars), fight);
    expect(wheelFightRequirement(guide, fight)).toBe("Choose a 7★ champion with both the Size M and Metal tags.");
    expect(reason(["Size: M", "Metal"])).toBeNull();
    expect(reason(["Size: M"])).toBe("Missing the Metal tag.");
    expect(reason(["Metal"])).toBe("Missing the Size M tag.");
    expect(reason(["Size: L"])).toBe("Missing both the Size M and Metal tags.");
    expect(reason(["Size M", "Metal"], 6)).toBe("Requires a 7★ copy.");
    expect(reason(["Metal"], 6)).toBe("Requires a 7★ copy. Missing the Size M tag.");
  });

  it("uses the same rules in the picker and on save with or without conflicting Classic advice", async () => {
    const source = await wheel(2);
    const base = basePlanGuide(source);
    const fight = resolveRoute(source).encounters[0].id;
    const heading = "Choose a 7★ champion with both the Size M and Defensive Utility tags.";
    const catalog = [
      { ...champion(1, [" #SIZE: M ", "Defensive:Utility"]), obtainable: [6] }, champion(2, ["Size: M"]),
      champion(3, ["Size M", "Defensive Utility"], false), champion(4, ["Defensive: Utility"], false),
      { ...champion(5, ["Size: M", "Defensive: Utility"]), owned: [{ stars: 6, rank: 5 }] },
    ];
    const classic: GuideAdvice = {
      key: "optional", title: "Optional", videoUrl: null, restrictions: { requiredClasses: ["SCIENCE"] },
      encounters: { [fight]: {
        headline: null, tips: null, videos: [], counterIds: [2, 4], restrictions: { requiredTags: [{ id: 1, name: "Other" }] },
      } },
    };
    for (const advice of [undefined, classic]) {
      const guide = { ...base, advice: advice && [advice] };
      expect(wheelFightRequirement(guide, fight)).toBe(heading);
      const draft = startDraft(source, guide, [], { fight });
      const limit = effectiveTeamLimit(source, guide);
      const { candidates } = pickCandidates(catalog, draft, "counter", limit, advice);
      expect(candidates.map(c => c.hasEligible)).toEqual([true, false, true, false, true]);
      const owned = pickCandidates(catalog, draft, "counter", limit, advice, { ownedOnly: true });
      expect(owned.candidates.map(c => c.hasEligible)).toEqual([true, false, false, false, false]);
      const save = (id: number, stars = 7) => validateRunProgress(source, guide, {
        choices: draft.route.choices, inactiveChoices: {}, selections: { [fight]: selection(id, stars) }, synergyChampionIds: [],
      }, catalog);
      for (const id of [1, 3, 5]) {
        expect(save(id).selections[fight]).toEqual(selection(id));
        expect(() => save(id, 6)).toThrow(/7★/);
      }
      for (const [id, reason] of [[2, "Missing the Defensive Utility tag."], [4, "Missing the Size M tag."]] as const) {
        expect(candidates[id - 1].reason).toBe(reason);
        expect(() => save(id)).toThrow(reason);
      }
    }
  });

  it("matches complete tags and never treats the old-pick exception as a rarity override", async () => {
    const source = await wheel(2);
    const guide = basePlanGuide(source);
    const fight = resolveRoute(source).encounters[3].id;
    const wrong = champion(1, ["Mighty Avengers", "Male"]);
    const entry = toRunRosterEntry(wrong, 7);
    expect(validateGuidePick(guide, entry, fight).valid).toBe(false);
    expect(validateGuidePick(guide, entry, fight, "prefight").valid).toBe(false);
    const kept = { preserveWheelPick: true };
    expect(validateGuidePick(guide, entry, fight, "counter", kept).valid).toBe(true);
    expect(validateGuidePick(guide, { ...entry, stars: 6 }, fight, "counter", kept).valid).toBe(false);
    expect(validateGuidePick(guide, toRunRosterEntry(champion(2, ["Avengers", "Male"]), 7), fight).valid).toBe(true);
  });

  it("preserves an unchanged private pick in place, checks replacements and rechecks before sharing or copying", async () => {
    const source = await wheel(1);
    const guide = basePlanGuide(source);
    const { choices, encounters: [gorr, dazzler] } = resolveRoute(source);
    const catalog = [champion(1, ["2019"]), champion(2, ["2024"]), champion(3, ["2021"])];
    const old: RunProgress = {
      choices, inactiveChoices: {}, selections: { [gorr.id]: selection(1) }, synergyChampionIds: [],
    };
    const edit = (selections: RunProgress["selections"], recheckEligibility = false) =>
      validateRunProgress(source, guide, { ...old, selections }, catalog, old, { recheckEligibility });
    const kept = { [gorr.id]: { ...selection(1), revivesUsed: 2 }, [dazzler.id]: selection(3) };
    expect(edit(kept).selections).toEqual(kept);
    expect(() => edit(kept, true)).toThrow("Missing the 2024 tag.");
    expect(() => edit({ [gorr.id]: selection(3) })).toThrow(/2024/);
    expect(() => edit({ [gorr.id]: selection(1, 6) })).toThrow(/7★/);
    expect(() => edit({ [dazzler.id]: selection(1) })).toThrow(/2021/);
    expect(() => edit({ [gorr.id]: { ...selection(1), prefight: selection(1).counter } })).toThrow(/2024/);
    const fixed = { ...kept, [gorr.id]: selection(2) };
    expect(edit(fixed, true).selections).toEqual(fixed);
    expect(edit({}).selections).toEqual({});
  });

  it("requires the exact native identity and all placements regardless of array order or display names", async () => {
    const source = await wheel(1);
    const guide = basePlanGuide(source);
    expect(isWheelLayout({ key: source.key, version: "future" })).toBe(false);
    expect(isWheelLayout({ key: "quest:similar", version: source.version })).toBe(false);
    const [first, ...others] = source.encounters;
    const relabeled = [...source.encounters].reverse().map(f => ({ ...f, name: "Other" }));
    expect(basePlanGuide({ ...source, encounters: relabeled }).wheelRules).toEqual(guide.wheelRules);
    for (const variant of [
      { key: "quest:similar" }, { version: "future" }, { ref: { kind: "quest" as const, questId: "me_wheelfate2025_2" } },
      { teamLimit: 1 }, { championRequirement: undefined }, { encounters: others }, { encounters: [others[0], ...others] },
      { encounters: [{ ...first, gameId: "different" }, ...others] }, { encounters: [{ ...first, id: "moved" }, ...others] },
      { nodes: { ...source.nodes, [first.nodeId]: { ...source.nodes[first.nodeId], encounterIds: [] } } },
    ]) {
      const unrelated = basePlanGuide({ ...source, ...variant });
      expect(unrelated.wheelRules).toBeUndefined();
      expect(validateGuidePick(unrelated, toRunRosterEntry(champion(1, []), 7), first.id).valid).toBe(true);
    }
    for (const unknown of [null, undefined, "__proto__", "constructor", "me_wheelfate2025_2:20,6:subBoss01ID"]) {
      expect(wheelFightRequirement(guide, unknown)).toBeNull();
    }
  });
});
