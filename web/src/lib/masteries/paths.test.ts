import { describe, expect, it } from "vitest";
import { MASTERIES } from "./catalog";
import { MASTERY_PATHS } from "./paths";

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
