import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CATALOG_VERSION, MASTERIES } from "./catalog";

describe("Mastery Builder catalog", () => {
  it("uses stable identifiers and unique grid positions within each tree", () => {
    expect(CATALOG_VERSION).toBe("2026-12-26");
    expect(MASTERIES).toHaveLength(55);
    expect(new Set(MASTERIES.map(node => node.id)).size).toBe(MASTERIES.length);
    expect(new Set(MASTERIES.map(node => [node.tree, node.x, node.y].join("/"))).size).toBe(MASTERIES.length);
    for (const { id, name, x, y } of MASTERIES) {
      expect(id).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
      expect(name.trim()).not.toBe("");
      expect(Number.isInteger(x) && x >= 0 && x <= 16).toBe(true);
      expect(Number.isInteger(y) && y >= 0 && y <= 7).toBe(true);
    }
  });

  it.each([
    ["Offense", 20, 92],
    ["Defense", 16, 70],
    ["Proficiencies", 19, 65],
  ] as const)("preserves the node and level counts for %s", (tree, nodes, levels) => {
    const group = MASTERIES.filter(node => node.tree === tree);
    expect(group).toHaveLength(nodes);
    expect(group.reduce((sum, node) => sum + node.maxRank, 0)).toBe(levels);
    for (const node of group) expect([3, 4, 5, 9]).toContain(node.maxRank);
  });

  it("keeps the original limits and positions of representative nodes", () => {
    expect(MASTERIES).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "strength", maxRank: 9, x: 0, y: 3 }),
      expect.objectContaining({ id: "block-proficiency", maxRank: 4, x: 4, y: 5 }),
      expect.objectContaining({ id: "dexterity", maxRank: 3, x: 4, y: 7 }),
      expect.objectContaining({ id: "mystic-dispersion", maxRank: 5, x: 10, y: 5 }),
    ]));
  });

  it("ships a static, path-only symbol for every node", () => {
    for (const { id } of MASTERIES) {
      const svg = readFileSync(`web/public/masteries/${id}.svg`, "utf8").trim().split(/\r?\n/);
      expect(svg.shift()).toBe('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40" fill="#fff">');
      expect(svg.pop()).toBe("</svg>");
      expect(svg.length).toBeGreaterThan(0);
      for (const path of svg) expect(path).toMatch(/^  <path d="[MmLlHhVvCcSsQqTtAaZz0-9eE+., -]+"\/>$/);
    }
  });
});
