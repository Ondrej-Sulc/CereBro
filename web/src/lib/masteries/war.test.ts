import { describe, expect, it } from "vitest";
import { checkWarMasteries, parseMasteryRequirements, readMasteryRequirements, type MasteryRequirement } from "./war";

const deep: MasteryRequirement = { id: "deep-wounds", rank: 4, mode: "required" };
const off: MasteryRequirement = { id: "recoil", rank: 0, mode: "disabled" };
const prefer: MasteryRequirement = { id: "willpower", rank: 2, mode: "recommended" };
const setup = (slot: number, ranks: Record<string, number>) => ({ slot, name: "Test", ranks });
const fight = (node: number, ...rules: MasteryRequirement[]) => ({ node, battlegroup: 1, masteryRequirements: rules });

describe("war mastery requirements", () => {
  it("only accepts distinct catalog entries with legal rank and mode pairs", () => {
    expect(parseMasteryRequirements([deep, off, prefer])).toEqual([deep, off, prefer]);
    for (const bad of [null, {}, [deep, deep], [{ ...deep, rank: 5.5 }], [{ ...deep, rank: 6 }],
      [{ ...deep, mode: "anything" }], [{ ...deep, id: "unknown" }], [{ ...off, rank: 1 }], [{ ...deep, rank: 0 }]]) {
      expect(() => parseMasteryRequirements(bad)).toThrow();
      expect(readMasteryRequirements(bad)).toEqual([]);
    }
  });

  it("never assembles one setup out of several saves, even across battlegroups", () => {
    const rules = [fight(1, deep), { ...fight(2, off), battlegroup: 2 }];
    const a = setup(1, { "deep-wounds": 5, recoil: 1 });
    const b = setup(2, { "deep-wounds": 3, recoil: 0 });
    expect(checkWarMasteries(rules, [a, b]).status).toBe("split");
    expect(checkWarMasteries(rules, [b]).status).toBe("miss");
    const c = setup(3, { "deep-wounds": 4, recoil: 0 });
    expect(checkWarMasteries(rules, [a, b, c])).toMatchObject({ status: "match", setup: c });
  });

  it("distinguishes no setup, unknown, and explicit zero", () => {
    expect(checkWarMasteries([fight(1, off)], []).status).toBe("empty");
    expect(checkWarMasteries([fight(1, off)], [setup(1, {})]).status).toBe("unknown");
    expect(checkWarMasteries([fight(1, off)], [setup(1, { recoil: 0 })]).status).toBe("match");
    expect(checkWarMasteries([], []).status).toBe("none");
  });

  it("detects contradictions including disabled prerequisites without needing a saved setup", () => {
    for (const id of ["recoil", "double-edge"]) {
      expect(checkWarMasteries([fight(7, off), fight(30, { ...deep, id, rank: 1 })], []))
        .toMatchObject({ status: "conflict", conflict: [{ node: 7 }, { node: 30 }] });
    }
  });

  it("uses recommendations to choose between matches without making them mandatory", () => {
    const a = setup(1, { recoil: 0 });
    const b = setup(2, { recoil: 0, willpower: 3 });
    const c = setup(3, { recoil: 1, willpower: 3 });
    const rules = [fight(1, off, prefer)];
    expect(checkWarMasteries(rules, [a, c])).toMatchObject({ status: "match", setup: a });
    expect(checkWarMasteries(rules, [a, b])).toMatchObject({ status: "match", setup: b });
    expect(checkWarMasteries([fight(2, prefer)], [a]).status).toBe("optional");
    expect(checkWarMasteries([fight(2, prefer)], [b]).status).toBe("suggestion");
  });
});
