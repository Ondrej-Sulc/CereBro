import { describe, expect, it } from "vitest";
import { MASTERIES } from "./catalog";
import { masteryEffect } from "./effects";

describe("Mastery effect summaries", () => {
  it.each(MASTERIES)("describes every rank of $id, including the cap", ({ id, maxRank }) => {
    const effects = Array.from({ length: maxRank }, (_, i) => masteryEffect(id, i + 1));
    expect(new Set(effects).size).toBe(maxRank);
    for (const effect of effects) {
      expect(effect).toMatch(/\d/);
      expect(effect).not.toMatch(/undefined|NaN|[{}[\]<>]|\.\d{3}/);
    }
    expect(masteryEffect(id, 0)).toBe("");
    expect(masteryEffect(id, maxRank + 1)).toBe("");
  });

  it("does not invent benefits for unknown nodes or fractional ranks", () => {
    expect(masteryEffect("unlisted", 1)).toBe("");
    expect(masteryEffect("strength", 1.5)).toBe("");
  });

  it("preserves tradeoffs and different units at the selected rank", () => {
    expect(masteryEffect("double-edge", 2)).toMatch(/20% Attack.*15% Health over 12s/);
    expect(masteryEffect("liquid-courage", 3)).toMatch(/30% Attack.*0\.6% Health per second/);
    expect(masteryEffect("recoil", 2)).toMatch(/45% Attack.*7\.5% Health/);
    expect(masteryEffect("willpower", 2)).toMatch(/100 Armor Rating.*0\.6% Health.*Robots/);
    expect(masteryEffect("parry", 1)).toMatch(/15%.*1s.*0\.5s/);
    expect(masteryEffect("wisdom", 2)).toContain("+20 XP");
    expect(masteryEffect("intelligence", 5)).toContain("+20% Summoner XP");
    expect(masteryEffect("limber", 5)).toContain("48%");
  });
});
