import { expect, it } from "vitest";
import { MASTERIES } from "./catalog";
import { unlockCosts } from "./unlock-costs";
import { masteryUnlockPlan } from "./unlocks";

const find = (id: string) => MASTERIES.find(node => node.id === id)!;

it("covers every catalog rank, including explicit free unlocks", () => {
  expect(Object.keys(unlockCosts).sort()).toEqual(MASTERIES.map(node => node.id).sort());
  expect(Object.values(unlockCosts).flat()).toHaveLength(227);
  for (const node of MASTERIES) {
    expect(unlockCosts[node.id]).toHaveLength(node.maxRank);
    for (const [level, cost] of unlockCosts[node.id]) {
      expect(level).toBeGreaterThan(0);
      for (const amount of Object.values(cost)) expect(amount).toBeGreaterThan(0);
    }
  }
  expect(masteryUnlockPlan(find("strength"), 9).total).toEqual({});
  expect(masteryUnlockPlan(find("dexterity"), 3).total).toEqual({ units: 5 });
});

it("counts the first rank of each prerequisite and every target rank once", () => {
  const plan = masteryUnlockPlan(find("assassin"), 3);
  expect(plan.steps.map(step => step.id)).toEqual(["despair", "deep-wounds", "assassin", "assassin", "assassin"]);
  expect(plan.level).toBe(21);
  expect(plan.total).toEqual({ carbonadium: 6, stony: 8 });
  expect(masteryUnlockPlan(find("precision"), 5).total).toEqual({ stony: 7 });
  expect(masteryUnlockPlan(find("mystic-dispersion"), 5).total).toEqual({ mystic: 155 });
});

it("uses the highest saved rank across setups without adding them or crediting unknown ranks", () => {
  const plan = masteryUnlockPlan(find("assassin"), 3, [
    { ranks: { despair: 2, assassin: 1 } },
    { ranks: { "deep-wounds": 0, assassin: 2 } },
  ]);
  expect(plan.steps.map(step => step.covered)).toEqual([true, false, true, true, false]);
  expect(plan.total).toEqual({ carbonadium: 2, stony: 4 });
});
