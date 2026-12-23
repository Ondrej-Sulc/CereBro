import { describe, expect, it } from "vitest";
import { findQuest, loadQuestMap } from "@cerebro/core/data/game-quests";
import { projectQuestSource } from "../explorer-planning/graph";
import { basePlanGuide, enforcedRules } from "../explorer-planning/guide-rules";
import { resolveRoute } from "../explorer-planning/route";
import { toRunRosterEntry } from "./champion";
import { decodeState, encodeState, parseInput, saveSchema, sharingSchema } from "./state";
import { champions, draft as content, guide, objective, progress, source } from "./test-fixtures";
import type { RunProgress } from "./types";
import { validateRunProgress } from "./validation";

const draft = { ...content, createKey: "a8691be8-a366-4ac4-a37f-6bed8d12b9ae" };

describe("Explorer run wire format", () => {
  it("round trips all stored progress including dormant branches and Unicode titles", () => {
    expect(parseInput(saveSchema, draft)).toEqual(draft);
    expect(decodeState(JSON.parse(JSON.stringify(encodeState(progress))))).toEqual(progress);
    expect(() => decodeState({ ...progress, version: 2 })).toThrow();
    expect(() => decodeState({ ...progress, version: 1, injected: true })).toThrow();
  });

  it.each([
    { title: "   " }, { title: "A".repeat(101) }, { title: "a\0b" },
    { playerId: "other" }, { id: "editor" }, { revision: 1 }, { id: "editor", revision: 0 },
    { createKey: undefined }, { createKey: "x" }, { id: "editor", revision: 1 }, { createDigest: "a".repeat(64) },
    { copyOf: { id: "old" } }, { copyOf: { id: "old", revision: 0 } },
    { id: "edit", revision: 1, copyOf: { id: "old", revision: 2 } },
    { copyOf: { id: "old", revision: 1, playerId: "forged" } },
    { shareToken: "injected" }, { importedFromId: "plan" }, { sourceDigest: "a".repeat(64) },
    { ruleDigest: "a".repeat(64) },
    { scopeKey: "__proto__" }, { synergyChampionIds: [1, 1] }, { synergyChampionIds: [0] },
    { synergyStars: { 1: 0 } }, { synergyStars: { 2: 8 } }, { synergyStars: { 3: "7" } },
    { selections: JSON.parse('{"__proto__":{}}') },
    { choices: { constructor: "x" } }, { inactiveChoices: { left: "" } },
    { ref: { kind: "tower", towerId: "tower", blockNumber: 0 } },
    { ref: { kind: "quest", questId: "q", blockNumber: 1 } },
  ])("rejects malformed or privileged input %#", patch => {
    expect(saveSchema.safeParse({ ...draft, ...patch }).success).toBe(false);
  });

  it.each([
    { revivesUsed: 100 }, { revivesUsed: -1 }, { revivesUsed: 0.5 }, { revivesUsed: "2" },
    { counter: { championId: 2, stars: 8 } }, { prefight: { championId: -1, stars: 7 } },
    { counter: { championId: 2, stars: 5, isOwned: true } },
  ])("rejects malformed assignment %#", patch => {
    expect(saveSchema.safeParse({ ...draft, selections: { a: { ...draft.selections.a, ...patch } } }).success).toBe(false);
  });

  it("only exposes sharing through revisioned enable/disable operations", () => {
    expect(sharingSchema.safeParse({ id: "run", revision: 2, shared: true }).success).toBe(true);
    expect(sharingSchema.safeParse({ id: "run", revision: 2, shared: true, token: "manual" }).success).toBe(false);
  });
});

describe("Explorer route and team validation", () => {
  it.each(["me_grandmastergauntlet_1", "me_grandmastergauntlet_2"])(
    "limits %s to five active champions while preserving saved route identity", async id => {
      const quest = findQuest(id)!;
      const map = (await loadQuestMap(id))!;
      const gauntlet = projectQuestSource(quest, map);
      const base = basePlanGuide(gauntlet);
      const unverified = projectQuestSource(quest, { ...map, swapPoints: undefined });
      expect(gauntlet).toMatchObject({ teamLimit: null, defaultTeamLimit: 5, version: unverified.version });
      expect(enforcedRules(base)).toBe(enforcedRules(basePlanGuide(unverified)));

      const route = resolveRoute(gauntlet, { pathIndex: 0 });
      const catalog = [1, 2, 3, 4, 5, 6].map(id => ({ ...champions[0], id, gameId: "test-" + id }));
      const five: RunProgress = {
        choices: route.choices, inactiveChoices: {}, synergyChampionIds: [],
        selections: Object.fromEntries(route.encounters.slice(0, 5).map((fight, index) => [
          fight.id, { counter: { championId: index + 1, stars: 7 }, prefight: null, revivesUsed: 0 },
        ])),
      };
      const six = { ...five, synergyChampionIds: [6], synergyStars: { 6: 7 } };
      expect(validateRunProgress(gauntlet, base, five, catalog)).toEqual(five);
      expect(() => validateRunProgress(gauntlet, base, six, catalog)).toThrow(/up to 5/);
      expect(() => validateRunProgress(gauntlet, base, six, catalog, six)).toThrow(/up to 5/);
      expect(validateRunProgress(gauntlet, base, five, catalog, six)).toEqual(five);
      expect(() => validateRunProgress(gauntlet, { ...base, teamLimit: 3 }, five, catalog)).toThrow(/up to 3/);
      expect(validateRunProgress(gauntlet, { ...base, unlimitedSwaps: true }, six, catalog)).toEqual(six);
      expect(validateRunProgress(unverified, base, six, catalog)).toEqual(six);
    },
  );

  it("uses active assignments only for team size, retains the dormant memory and validates every rarity", () => {
    expect(validateRunProgress(source, guide, progress, champions)).toEqual(progress);
    expect(toRunRosterEntry(champions[0], 5)).toMatchObject({ isUnowned: true, stars: 5 });
    expect(toRunRosterEntry(champions[0], 7)).toMatchObject({ isUnowned: false, stars: 7, rank: 2 });
    expect(() => validateRunProgress(source, guide,
      { ...progress, synergyChampionIds: [3], synergyStars: { 3: 6 } }, champions)).toThrow(/up to 2/);
    expect(() => validateRunProgress(source, { ...guide, teamLimit: 1 }, progress, champions)).toThrow(/up to 1/);
    expect(() => validateRunProgress(source, { ...guide, teamLimit: 10 },
      { ...progress, synergyChampionIds: [3], synergyStars: { 3: 6 } }, champions)).toThrow(/up to 2/);
  });

  it.each<Partial<RunProgress>>([
    { choices: {} }, { choices: { start: "left", left: "missing" } },
    { choices: { ...progress.choices, right: "d" } }, { inactiveChoices: { start: "right" } },
    { inactiveChoices: { right: "boss" } }, { inactiveChoices: { a: "boss" } },
    { selections: { "unknown": progress.selections.a } },
    { selections: { a: { ...progress.selections.a, counter: { championId: 55, stars: 5 } } } },
    { selections: { d: { ...progress.selections.d, counter: { championId: 3, stars: 7 } } } },
    { selections: { a: { ...progress.selections.a, prefight: { championId: 1, stars: 5 } } } },
  ])("rejects forged branch, placement or champion %#", patch => {
    expect(() => validateRunProgress(source, guide, { ...progress, ...patch }, champions)).toThrow();
  });

  it("applies required routes and endpoints to every submitted selection", () => {
    const run = { ...progress, choices: { start: "right", right: "c" }, inactiveChoices: {}, selections: {} };
    expect(validateRunProgress(source, objective, run, champions)).toEqual(run);
    expect(() => validateRunProgress(source, objective, progress, champions)).toThrow();
    expect(() => validateRunProgress(source, objective, {
      ...run, selections: { boss: progress.selections.d },
    }, champions)).toThrow(/outside/);
    expect(() => validateRunProgress(source, objective, {
      ...run, selections: { c: progress.selections.d },
    }, champions)).toThrow(/TECH/);
    expect(() => validateRunProgress(source, objective, { ...run, synergyChampionIds: [3] }, champions)).toThrow();
  });

  it("preserves missing historical rarities in place without inventing ownership or a new selection", () => {
    const legacy = { ...progress, selections: { a: {
      counter: { championId: 1, stars: null }, prefight: null, revivesUsed: 1,
    } } };
    expect(validateRunProgress(source, guide, legacy, champions, legacy)).toEqual(legacy);
    expect(() => validateRunProgress(source, guide, legacy, champions)).toThrow();
    expect(() => validateRunProgress(source, guide, {
      ...legacy, selections: { b: legacy.selections.a },
    }, champions, legacy)).toThrow();
  });

  it("preserves inaccessible imported continuation data even when a client omits the hidden rows", () => {
    const partial = { ...progress, choices: { start: "right", right: "c" }, inactiveChoices: {}, selections: {} };
    const historical = { ...partial, inactiveChoices: { left: "a" }, selections: { boss: progress.selections.d } };
    expect(validateRunProgress(source, objective, partial, champions, historical)).toEqual(historical);
    expect(() => validateRunProgress(source, objective, {
      ...partial, selections: { boss: { ...progress.selections.d, revivesUsed: 0 } },
    }, champions, historical)).toThrow(/outside/);
    expect(() => validateRunProgress(source, objective,
      { ...partial, inactiveChoices: { left: "b" } }, champions, historical)).toThrow(/branch/);
  });

  it("uses each exact copy once on the active path and pairs its own pre-fight only for Unlimited Swaps", () => {
    const map = { ...source, teamLimit: null };
    const swap = { ...guide, teamLimit: null, unlimitedSwaps: true };
    const seven = { championId: 1, stars: 7 };
    const six = { ...seven, stars: 6 };
    const paired = { counter: seven, prefight: seven, revivesUsed: 2 };
    const plan = {
      ...progress, selections: {
        a: paired, d: paired, boss: { ...paired, counter: six, prefight: six },
      },
    };
    expect(validateRunProgress(map, swap, plan, champions)).toEqual(plan);
    expect(() => validateRunProgress(map, { ...guide, teamLimit: null }, plan, champions)).toThrow(/different/);
    expect(() => validateRunProgress(map, swap, {
      ...plan, selections: { ...plan.selections, boss: paired },
    }, champions)).toThrow(/already used/);
    for (const a of [
      { ...paired, counter: null }, { ...paired, prefight: six },
      { ...paired, prefight: { championId: 2, stars: 6 } },
    ]) {
      expect(() => validateRunProgress(map, swap, { ...plan, selections: { a } }, champions)).toThrow(/same counter/);
    }
    const onlyCounter = { ...paired, prefight: null };
    expect(validateRunProgress(map, swap, { ...plan, selections: { a: onlyCounter } }, champions))
      .toMatchObject({ selections: { a: onlyCounter } });
  });

  it("applies exact required team IDs and stars to all roles while allowing partial drafts", () => {
    const requiredTeam = { stars: 7, members: champions.slice(0, 2).map(c => ({ gameId: c.gameId!, name: c.name })) };
    const challenge = { ...guide, requiredTeam };
    const eligible = champions.map(c => ({ ...c, obtainable: [5, 6, 7] }));
    const empty = { ...progress, selections: {} };
    expect(validateRunProgress(source, challenge, empty, eligible)).toEqual(empty);
    const synergy = { ...empty, synergyChampionIds: [2], synergyStars: { 2: 7 } };
    expect(validateRunProgress(source, challenge, synergy, eligible)).toEqual(synergy);
    for (const patch of [
      { synergyStars: { 2: 6 } }, { synergyStars: {} }, { synergyStars: { "02": 7 } },
      { synergyChampionIds: [3], synergyStars: { 3: 7 } },
    ] as Partial<RunProgress>[]) {
      expect(() => validateRunProgress(source, challenge, { ...synergy, ...patch }, eligible)).toThrow();
    }
    for (const role of ["counter", "prefight"] as const) {
      const withPick = (championId: number, stars: number) => ({
        ...empty, selections: { a: { counter: null, prefight: null, revivesUsed: 0, [role]: { championId, stars } } },
      });
      expect(validateRunProgress(source, challenge, withPick(1, 7), eligible)).toEqual(withPick(1, 7));
      expect(validateRunProgress(source, challenge, withPick(2, 7), eligible)).toEqual(withPick(2, 7));
      expect(() => validateRunProgress(source, challenge, withPick(2, 6), eligible)).toThrow();
      expect(() => validateRunProgress(source, challenge, withPick(3, 7), eligible)).toThrow();
    }
  });
});
