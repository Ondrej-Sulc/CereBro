import { describe, expect, it } from "vitest";
import { DEFAULT_MASTERY_BUDGET, masteryRequirement, validateMasteries } from "./validation";

describe("Mastery allocation", () => {
  it("counts recorded points even on incomplete paths and preserves signed balances", () => {
    expect(DEFAULT_MASTERY_BUDGET).toBe(61);
    expect(validateMasteries({})).toEqual({ total: 0, remaining: 61, issues: [] });
    const ranks = Object.freeze({ vitality: 1, parry: 0, precision: 5 });
    expect(validateMasteries(ranks, 4)).toEqual({
      total: 6, remaining: -2,
      issues: [{ id: "precision", kind: "prerequisite", prerequisiteId: "lesser-precision", required: 1, available: 0 }],
    });
  });

  it("reports a shared missing prerequisite once, whether omitted or explicitly zero", () => {
    const ranks = { "lesser-cruelty": 1, cruelty: 5, "lesser-precision": 1, precision: 5 };
    const expected = [
      { id: "lesser-cruelty", kind: "prerequisite", prerequisiteId: "pierce", required: 1, available: 0 },
    ];
    expect(validateMasteries(ranks).issues).toEqual(expected);
    expect(validateMasteries({ ...ranks, pierce: 0 }).issues).toEqual(expected);
  });

  it("excludes incomplete paths from points available for a threshold", () => {
    const ranks = { vitality: 9, "greater-vitality": 4, recovery: 3, willpower: 1 };
    expect(validateMasteries(ranks).issues).toEqual([
      { id: "recovery", kind: "prerequisite", prerequisiteId: "salve", required: 1, available: 0 },
      { id: "willpower", kind: "spend", required: 15, available: 13 },
    ]);
    expect(validateMasteries({ ...ranks, salve: 1 }).issues).toEqual([]);
  });

  it("counts the Fury branch towards 15 Offense only after its own threshold is met", () => {
    const ranks = { strength: 3, "extended-fury": 4, "enhanced-fury": 4, despair: 3, "deep-wounds": 5 };
    expect(validateMasteries(ranks).issues).toEqual([
      { id: "extended-fury", kind: "spend", required: 4, available: 3 },
      { id: "despair", kind: "spend", required: 15, available: 3 },
    ]);
    expect(validateMasteries({ ...ranks, strength: 4 }).issues).toEqual([
      { id: "despair", kind: "spend", required: 15, available: 12 },
    ]);
    expect(validateMasteries({ ...ranks, strength: 7 }).issues).toEqual([]);
  });

  it("groups locked branches per tree and never lets them or their descendants unlock one another", () => {
    const ranks = {
      strength: 9, "greater-strength": 5, "glass-cannon": 3, recoil: 2, "double-edge": 3, despair: 1,
      vitality: 9, "greater-vitality": 5, "serum-science": 3, willpower: 3, coagulate: 2,
      parry: 3, limber: 4, stupefy: 3, "mystic-dispersion": 5, "detect-tech": 2, "scouter-lens": 3,
    };
    expect(validateMasteries(ranks).issues).toEqual([
      { id: "glass-cannon", kind: "spend", required: 15, available: 14 },
      { id: "serum-science", kind: "spend", required: 15, available: 14 },
      { id: "mystic-dispersion", kind: "spend", required: 11, available: 10 },
    ]);
    expect(validateMasteries({ ...ranks, courage: 1, salve: 1, dexterity: 1 }).issues).toEqual([]);
  });

  it("previews the spend needed for a descendant and distinguishes a missing prerequisite", () => {
    const ranks = { vitality: 9, "greater-vitality": 5 };
    expect(masteryRequirement("suture", ranks)).toContain("Spend 1 more point in earlier Defense");
    expect(masteryRequirement("suture", { ...ranks, suture: 1 })).toContain("Add a point to Coagulate");
    expect(masteryRequirement("suture", { ...ranks, salve: 1 })).toBeUndefined();
  });

  it("accepts the recorded 32/21/8 allocation and a partial 22/16 defense setup", () => {
    const offense = {
      strength: 1, "greater-strength": 1, courage: 1, pierce: 1, "lesser-cruelty": 1,
      "lesser-precision": 1, cruelty: 5, precision: 5, "glass-cannon": 3, despair: 3, "deep-wounds": 5, assassin: 5,
    };
    const defense = {
      vitality: 1, "greater-vitality": 1, "block-proficiency": 4, "perfect-block": 4,
      "stand-your-ground": 1, salve: 1, recovery: 3, willpower: 3, inequity: 3,
    };
    const proficiencies = { parry: 3, limber: 1, dexterity: 1, stupefy: 3 };
    expect(validateMasteries({ ...offense, ...defense, ...proficiencies })).toEqual({ total: 61, remaining: 0, issues: [] });
    const partial = {
      vitality: 1, "greater-vitality": 6, "block-proficiency": 1, "perfect-block": 1, "stand-your-ground": 5,
      "energy-resistance": 4, "physical-resistance": 4,
      parry: 2, limber: 5, dexterity: 1, stupefy: 3, "mystic-dispersion": 5,
    };
    expect(validateMasteries(partial)).toEqual({ total: 38, remaining: 23, issues: [] });
    const sampleOffense = { ...offense, despair: 1, "deep-wounds": 1, assassin: 2 };
    const full = { total: 61, remaining: 0, issues: [] };
    expect(validateMasteries({ ...partial, ...sampleOffense })).toEqual(full);
  });
});
