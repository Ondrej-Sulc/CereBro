import { describe, expect, it } from "vitest";
import { MASTERIES } from "./catalog";
import { editMasteryRank, MASTERY_PATHS } from "./paths";

describe("Mastery tree connectors", () => {
  it.each([
    ["Offense", 14],
    ["Defense", 12],
    ["Proficiencies", 7],
  ] as const)("connects nodes in %s from left to right without duplicate branches", (tree, count) => {
    const nodes = new Map(MASTERIES.filter(node => node.tree === tree).map(node => [node.id, node]));
    const paths = MASTERY_PATHS[tree];
    expect(paths).toHaveLength(count);
    expect(new Set(paths.map(([, to]) => to)).size).toBe(count);
    for (const [from, to] of paths) {
      expect(nodes.has(from)).toBe(true);
      expect(nodes.has(to)).toBe(true);
      expect(nodes.get(from)!.x).toBeLessThan(nodes.get(to)!.x);
    }
  });

  it("keeps the class and scouting nodes independent", () => {
    const connected = new Set(Object.values(MASTERY_PATHS).flat(2));
    expect(MASTERIES.filter(node => !connected.has(node.id)).map(node => node.id).sort()).toEqual([
      "pure-skill", "mutagenesis", "collar-tech", "serum-science", "cosmic-awareness", "mystic-dispersion",
      "detect-cosmic", "detect-skill", "detect-mutant", "detect-tech", "detect-science", "detect-mystic", "scouter-lens",
    ].sort());
  });
});

describe("Manual mastery increases", () => {
  it.each([
    ["precision", ["strength", "greater-strength", "pierce", "lesser-precision"]],
    ["double-edge", ["glass-cannon", "recoil"]],
    ["assassin", ["despair", "deep-wounds"]],
    ["stand-your-ground", ["vitality", "greater-vitality", "block-proficiency", "perfect-block"]],
    ["dexterity", ["parry", "limber"]],
    ["mystic-dispersion", []],
  ] as const)("fills only the connected path to %s", (id, parents) => {
    const { ranks } = editMasteryRank({ ranks: {} }, id, 1);
    expect(ranks).toEqual({ ...Object.fromEntries(parents.map(parent => [parent, 1])), [id]: 1 });
  });

  it("fills holes behind ranked nodes without reducing investments or touching other branches", () => {
    const before = { strength: 0, pierce: 2, cruelty: 1, parry: 3 };
    const draft = editMasteryRank({ ranks: before }, "cruelty", 5);
    expect(draft.ranks).toEqual({ ...before, strength: 1, "greater-strength": 1, "lesser-cruelty": 1, cruelty: 5 });
    expect(draft.allocation?.added).toBe(3);
    expect(before.strength).toBe(0);
    expect(editMasteryRank(draft, "courage", 1).allocation).toBeUndefined();
  });

  it("leaves sparse paths alone when lowering, zeroing or unsetting ranks", () => {
    const draft = { ranks: { precision: 3 } };
    expect(editMasteryRank(draft, "precision", 2).ranks).toEqual({ precision: 2 });
    expect(editMasteryRank(draft, "precision", 0).ranks).toEqual({ precision: 0 });
    expect(editMasteryRank(draft, "precision", undefined).ranks).toEqual({});
  });
});
