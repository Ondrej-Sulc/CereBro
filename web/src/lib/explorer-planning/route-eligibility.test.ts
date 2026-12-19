import { describe, expect, it } from "vitest";
import { findQuest, loadQuestMap } from "@cerebro/core/data/game-quests";
import { loadTowerBlock } from "@cerebro/core/data/game-quests/tower-events";
import { champions } from "../explorer-quest-runs/test-fixtures";
import type { RunChampion, RunPick, RunProgress } from "../explorer-quest-runs/types";
import { validateRunProgress } from "../explorer-quest-runs/validation";
import { projectQuestSource, projectTowerSource } from "./graph";
import { basePlanGuide } from "./guide-rules";
import { resolveRoute } from "./route";
import { hasSingleUseCounters, isSoloRoute, routeEditConflict, routeEligibilityConflict } from "./route-eligibility";

const wheel = ["me_wheelfate2025_1", "me_wheelfate2025_2", "me_wheelfate2025_3"];
const crucible = ["me_crucible_ch01_q01", "me_crucible_ch01_q02", "me_crucible_ch02_q01", "me_crucible_ch02_q02"];
const epoch = "me_pain2024_fin_quest";
const classes = ["SCIENCE", "TECH", "SKILL", "COSMIC", "MYSTIC", "MUTANT"] as const;
// Synthetic tags satisfy both opening placements so a rejection here tests copy usage.
const tags = ["2024", "2021", "2014", "2022", "Size: M", "Size: S", "Defensive: Utility", "Size: L", "Defensive: Tank"];
const catalog: RunChampion[] = classes.map((value, i) => ({
  ...champions[0], id: i + 1, gameId: "test-" + i, class: value, tags,
  tagRefs: tags.map((name, id) => ({ name, id })), obtainable: [5, 6, 7],
}));
const pick = (championId: number, stars = 7) => ({ championId, stars });
const row = (counter: RunPick | null, prefight: RunPick | null = null) => ({ counter, prefight, revivesUsed: 0 });

async function fixture(id: string, pathIndex = 0) {
  const quest = findQuest(id), map = await loadQuestMap(id);
  if (!quest || !map) throw new Error("Missing quest " + id);
  const source = projectQuestSource(quest, map);
  const guide = basePlanGuide(source);
  const route = resolveRoute(source, { pathIndex });
  const fights = route.encounters.map(f => f.id);
  const empty: RunProgress = { choices: route.choices, inactiveChoices: {}, selections: {}, synergyChampionIds: [] };
  const save = (progress: RunProgress, saved?: RunProgress, recheckEligibility = false) =>
    validateRunProgress(source, guide, progress, catalog, saved, { recheckEligibility });
  const candidate = (progress: RunProgress, fightId: string | null, value: RunPick,
    role: "counter" | "prefight" | "synergy" = "counter", saved?: RunProgress) =>
    routeEligibilityConflict(source, { ...progress, route, saved }, catalog, { role, fightId, pick: value });
  return { source, guide, route, fights, empty, save, candidate };
}

describe("one champion at a time", () => {
  it.each([...wheel, ...crucible])("uses each exact copy once on the current %s path", async id => {
    const { source, guide, fights: [a, b], empty, candidate, save } = await fixture(id);
    expect(isSoloRoute(source)).toBe(true);
    expect(hasSingleUseCounters(source)).toBe(true);
    expect(source.simultaneousTeamLimit).toBe(1);
    expect(guide.teamLimit).toBeNull();
    expect(guide.unlimitedSwaps).toBeFalsy();
    const first = { ...empty, selections: { [a]: row(pick(1), pick(1)) } };
    expect(candidate(first, b, pick(1))).toMatch(/same champion rarity/);
    expect(() => save({ ...first, selections: { ...first.selections, [b]: row(pick(1)) } })).toThrow(/same champion rarity/);
    expect(candidate(first, b, pick(2))).toBeNull();
    const legal = { ...first, selections: { ...first.selections, [b]: row(pick(2)) } };
    expect(save(legal)).toEqual(legal);
    expect(candidate(legal, a, pick(1))).toBeNull();
    expect(candidate(first, a, pick(2), "prefight")).toMatch(/same champion and rarity/);
    expect(() => save({ ...first, selections: { [a]: row(pick(1), pick(2)) } })).toThrow(/same champion and rarity/);
    expect(candidate(first, null, pick(2), "synergy")).toMatch(/synergy/);
    expect(() => save({ ...first, synergyChampionIds: [2], synergyStars: { 2: 7 } })).toThrow(/synergy/);
    expect(isSoloRoute({ ...source, version: "future" })).toBe(false);
    expect(isSoloRoute({ ...source, key: "quest:similar" })).toBe(false);
  });

  it("releases the replaced copy, clears its paired pre-fight in previews and checks the submitted pair as-is", async () => {
    const { fights: [a, b], empty, candidate, save } = await fixture(crucible[3]);
    const old = { ...empty, selections: { [a]: row(pick(1), pick(1)), [b]: row(pick(1, 6)) } };
    expect(save(old)).toEqual(old);
    expect(candidate(old, a, pick(1, 6))).toMatch(/same champion rarity/);
    expect(candidate(old, a, pick(2))).toBeNull();
    expect(candidate(old, a, pick(1, 6), "prefight")).toMatch(/same champion and rarity/);
    expect(old.selections[a]).toEqual(row(pick(1), pick(1)));
    expect(() => save({ ...old, selections: { [a]: row(pick(2), pick(1)) } })).toThrow(/same champion and rarity/);
    expect(() => save({ ...old, selections: { [a]: row(null, pick(2)) } })).toThrow(/same champion and rarity/);
    expect(save({ ...old, selections: { ...old.selections, [a]: row(pick(2)) } }).selections[a]).toEqual(row(pick(2)));
  });

  it("retains dormant copies without reserving them, then checks them on activation", async () => {
    const { source, fights: [a], empty, save, candidate } = await fixture(crucible[2]);
    const other = resolveRoute(source, { pathIndex: 1 });
    const [b, c] = other.encounters.map(f => f.id);
    const plan = { ...empty, selections: { [a]: row(pick(1)), [b]: row(pick(1)), [c]: row(pick(1)) } };
    expect(save(plan)).toEqual(plan);
    expect(candidate(plan, a, pick(1))).toBeNull();
    expect(() => save({ ...plan, choices: other.choices }, plan)).toThrow(/same champion rarity/);
  });

  it("grandfathers only exact old conflicts, so players can repair them without creating new ones", async () => {
    const { fights: [a, b, c], empty, save, candidate } = await fixture(crucible[3]);
    const old = { ...empty, selections: { [a]: row(pick(1), pick(2)), [b]: row(pick(1)) },
      synergyChampionIds: [3], synergyStars: { 3: 7 } };
    const edit = { ...old, selections: { ...old.selections, [a]: { ...old.selections[a], revivesUsed: 2 } } };
    expect(save(edit, old)).toEqual(edit);
    expect(() => save(edit, old, true)).toThrow(/synergy/);
    expect(() => save({ ...old, synergyStars: { 3: 6 } }, old)).toThrow(/synergy/);
    expect(() => save({ ...old, selections: { ...old.selections, [a]: row(pick(1), pick(3)) } }, old))
      .toThrow(/same champion and rarity/);
    expect(candidate(old, c, pick(1), "counter", old)).toMatch(/same champion rarity/);
    expect(() => save({ ...old, selections: { ...old.selections, [c]: row(pick(1)) } }, old)).toThrow(/same champion rarity/);
    const part = { ...empty, selections: { [a]: row(pick(1)), [b]: row(pick(1)) } };
    expect(save(part, old)).toEqual(part);
    expect(() => save(part, old, true)).toThrow(/same champion rarity/);
    expect(save(empty, old)).toEqual(empty);
  });

  it("warns about a saved Wheel duplicate and blocks selecting it while allowing independent repairs", async () => {
    const { source, route, fights, empty, candidate, save } = await fixture(wheel[0]);
    const [a, b] = fights;
    const old = { ...empty, selections: { [a]: row(pick(1)), [b]: row(pick(1)) } };
    const draft = { ...old, route, saved: old };
    expect(routeEligibilityConflict(source, draft, catalog)).toMatch(/Fights 1 and 2/);
    expect(routeEditConflict(source, draft, catalog)).toBeNull();
    expect(candidate(old, a, pick(1), "counter", old)).toMatch(/same champion rarity/);
    expect(candidate(old, b, pick(1), "counter", old)).toMatch(/same champion rarity/);
    expect(candidate(old, fights[6], pick(2), "counter")).toBeNull();
    expect(candidate(old, b, pick(2), "counter", old)).toBeNull();
    expect(save(old, old)).toEqual(old);
    expect(() => save(old, old, true)).toThrow(/same champion rarity/);
  });

  it("keeps a Wheel pick in its original role only on edits, never on a new copy or share", async () => {
    const { fights, empty, save } = await fixture(wheel[0]);
    const old = { ...empty, selections: { [fights[2]]: row(pick(1)) } }; // Missing Metal.
    expect(() => save(old)).toThrow(/Metal/);
    expect(save(old, old)).toEqual(old);
    expect(() => save(old, old, true)).toThrow(/Metal/);
    expect(() => save({ ...old, selections: { [fights[2]]: row(pick(2)) } }, old)).toThrow(/Metal/);
    expect(() => save({ ...old, selections: { [fights[2]]: row(pick(1), pick(1)) } }, old)).toThrow(/Metal/);
    expect(() => save({ ...old, selections: { [fights[3]]: row(pick(1)) } }, old)).toThrow(/Psychic Shielding/);
    expect(save(empty, old)).toEqual(empty);
  });

  it("does not infer solo rules from an unknown cap or a similar title", async () => {
    const { source, empty, fights: [a, b], save } = await fixture("me_painquest_accpt_quest");
    expect(source.teamLimit).toBeNull();
    expect(isSoloRoute(source)).toBe(false);
    expect(hasSingleUseCounters(source)).toBe(false);
    const valid = { ...empty, selections: { [a]: row(pick(1), pick(2)), [b]: row(pick(1)) } };
    expect(save(valid)).toEqual(valid);
  });
});

describe("Epoch fixed team and route gates", () => {
  it.each([
    [0, "SCIENCE", "TECH", 2], [1, "SKILL", "COSMIC", 2], [2, "MYSTIC", "MUTANT", 2],
    [3, "MYSTIC", "MUTANT", 3], [4, "SKILL", "COSMIC", 3], [5, "SCIENCE", "TECH", 3],
  ] as const)("checks path %i against its own class and rarity gates", async (index, left, right, needed) => {
    const { source, fights: [a], route, empty, candidate, save } = await fixture(epoch, index);
    expect(source.teamLimit).toBe(3);
    expect(route.pathIndex).toBe(index);
    expect(save(empty)).toEqual(empty);
    for (const champion of catalog) {
      for (const stars of [6, 7]) {
        const value = pick(champion.id, stars);
        const permitted = (champion.class === left || champion.class === right) && (needed === 2 || stars === 7);
        const plan = { ...empty, selections: { [a]: row(value) } };
        expect(candidate(empty, a, value) === null).toBe(permitted);
        if (permitted) expect(save(plan)).toEqual(plan);
        else expect(() => save(plan)).toThrow(/This path requires/);
      }
    }
  });

  it("requires space to complete a partial team, counts copies once, and releases only the replaced slot", async () => {
    const { fights: [a, b, c], empty, save, candidate } = await fixture(epoch);
    const first = { ...empty, selections: { [a]: row(pick(1, 6)) } };
    const repeated = { ...empty, selections: { ...first.selections, [b]: row(pick(1, 6)) } };
    expect(save(repeated)).toEqual(repeated);
    expect(candidate(first, a, pick(2, 6))).toBeNull();
    expect(candidate(repeated, a, pick(2, 6))).toMatch(/2 of 3/);
    expect(candidate(first, a, pick(2, 6), "prefight")).toMatch(/2 of 3/);
    expect(candidate(first, null, pick(2, 6), "synergy")).toMatch(/2 of 3/);
    expect(() => save({ ...first, selections: { [a]: row(pick(1, 6), pick(2, 6)) } })).toThrow(/2 of 3/);
    expect(() => save({ ...first, synergyChampionIds: [2], synergyStars: { 2: 6 } })).toThrow(/2 of 3/);
    expect(() => save({ ...first, synergyChampionIds: [3], synergyStars: { 3: 7 } })).toThrow(/SCIENCE or TECH/);
    const full = { ...first, selections: { ...first.selections, [b]: row(pick(1)), [c]: row(pick(2)) } };
    expect(save(full)).toEqual(full);
    expect(candidate(full, b, pick(2, 5))).toMatch(/2 of 3/);
    expect(candidate(full, a, pick(2, 5))).toBeNull();
    expect(candidate(full, null, pick(2, 5), "synergy")).toMatch(/three champion copies/);
  });

  it("offers either repair after a path change with two invalid shared placements", async () => {
    const from = await fixture(epoch, 1);
    const { source, route, empty, save, candidate } = await fixture(epoch, 5);
    const [a, b] = ["22,32", "22,29"].map(node => route.encounters.find(f => f.nodeId === node)!.id);
    const selections = { [a]: row(pick(3)), [b]: row(pick(4)) };
    const old = from.save({ ...from.empty, selections });
    const next = { ...empty, selections };
    expect(() => save(next, old)).toThrow(/SCIENCE or TECH/);
    expect(routeEditConflict(source, { ...next, route, saved: old }, catalog)).toMatch(/SCIENCE or TECH/);
    for (const id of [a, b]) {
      expect(candidate(next, id, pick(1), "counter", old)).toBeNull();
      expect(candidate(next, id, pick(2), "counter", old)).toBeNull();
      expect(candidate(next, id, pick(3), "counter", old)).toMatch(/SCIENCE or TECH/);
      expect(candidate(next, id, pick(1, 6), "counter", old)).toMatch(/3 of 3/);
    }
    const partial = { ...next, selections: { ...selections, [a]: row(pick(1)) } };
    expect(() => save(partial, old)).toThrow(/SCIENCE or TECH/);
    const fixed = { ...next, selections: { [a]: row(pick(1)), [b]: row(pick(2)) } };
    expect(save(fixed, old)).toEqual(fixed);
  });

  it("rechecks a shared placement on a new path and lets an old team be repaired in place", async () => {
    const { empty, fights: [a, b], save, source, route, candidate } = await fixture(epoch, 1);
    const old = { ...empty, selections: { [a]: row(pick(1, 6)), [b]: row(pick(2, 6)) } };
    const draft = { ...old, route, saved: old };
    expect(routeEligibilityConflict(source, draft, catalog)).toMatch(/SKILL or COSMIC/);
    expect(routeEditConflict(source, draft, catalog)).toBeNull();
    expect(candidate(old, a, pick(1, 6), "counter", old)).toMatch(/SKILL or COSMIC/);
    expect(candidate(old, a, pick(3), "counter", old)).toBeNull();
    expect(save(old, old)).toEqual(old);
    expect(() => save(old, old, true)).toThrow(/SKILL or COSMIC/);
    const partial = { ...old, selections: { ...old.selections, [a]: row(pick(3)) } };
    expect(save(partial, old)).toEqual(partial);
    expect(save(empty, old)).toEqual(empty);
    const valid = { ...empty, selections: { [a]: row(pick(3)) } };
    const next = resolveRoute(source, { pathIndex: 5 });
    expect(next.encounters[0].id).toBe(a);
    expect(() => save({ ...valid, choices: next.choices }, valid)).toThrow(/SCIENCE or TECH/);
    expect(routeEligibilityConflict({ ...source, version: "future" }, { ...old, route }, catalog)).toBeNull();
  });

  it("keeps historical unknown rarities in place but requires an explicit copy to publish them", async () => {
    const { empty, fights: [a], source, route, save } = await fixture(epoch, 5);
    const unknown = { ...empty, selections: { [a]: row({ championId: 1, stars: null }) } };
    expect(routeEligibilityConflict(source, { ...unknown, route, saved: unknown }, catalog)).toMatch(/rarity/);
    expect(save(unknown, unknown)).toEqual(unknown);
    expect(() => save(unknown, unknown, true)).toThrow(/owned or obtainable rarity/);
    const synergy = { ...empty, synergyChampionIds: [1] };
    expect(save(synergy, synergy)).toEqual(synergy);
    expect(() => save(synergy, synergy, true)).toThrow(/rarity for this synergy/);
    expect(save(empty, unknown, true)).toEqual(empty);
  });
});

it("preserves old Tower assignments strictly by role and copy for owner edits only", async () => {
  const tower = { id: "event_ggsfa1", name: "Test", blockNumbers: [1, 2] };
  const block = await loadTowerBlock(tower.id, 1);
  if (!block) throw new Error("Missing tower block");
  const source = projectTowerSource({ tower, block, floors: [...block.floors] });
  const guide = basePlanGuide(source), id = source.encounters[0].id;
  const empty: RunProgress = { choices: {}, inactiveChoices: {}, selections: {}, synergyChampionIds: [] };
  const old = { ...empty, selections: { [id]: row(pick(1), pick(2)) } };
  const save = (progress: RunProgress, saved: RunProgress, recheckEligibility = false) =>
    validateRunProgress(source, guide, progress, catalog, saved, { recheckEligibility });
  expect(save(old, old)).toEqual(old);
  expect(() => save(old, old, true)).toThrow(/Green Goblin/);
  expect(() => save({ ...old, selections: { [id]: row(pick(2), pick(1)) } }, old)).toThrow(/Green Goblin/);
  expect(() => save({ ...old, selections: { [id]: row(pick(1), pick(2, 6)) } }, old)).toThrow(/Green Goblin/);
  const synergy = { ...empty, synergyChampionIds: [1], synergyStars: { 1: 7 } };
  expect(save(synergy, synergy)).toEqual(synergy);
  expect(() => save(synergy, synergy, true)).toThrow(/synergy/);
  expect(() => save({ ...synergy, synergyStars: { 1: 6 } }, synergy)).toThrow(/synergy/);
  expect(save(empty, old)).toEqual(empty);
});
