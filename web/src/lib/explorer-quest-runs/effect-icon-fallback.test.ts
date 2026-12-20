import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import original from "@cerebro/core/data/game-node-modifiers/artwork.json";
import profile from "@cerebro/core/data/game-node-modifiers/artwork-profile.json";
import extension from "@cerebro/core/data/game-node-modifiers/v3-native-icons/glyphs.json";
import synergies from "@cerebro/core/data/synergy-icons.json";
import { plannerEffectGlyphs, plannerEffectIcon } from "./effect-icon-fallback";

describe("planner effect artwork", () => {
  it("preserves recorded URLs and skips ambiguous, unsupported and approximate names", () => {
    expect(plannerEffectIcon("Genesis", "/recorded.svg")).toBe("/recorded.svg");
    expect(plannerEffectIcon("Genesis")).toMatch(/^\/node-modifiers\/icons\/a3388770/);
    expect(plannerEffectIcon("Special Evade")).toMatch(/^\/node-modifiers\/v3\/icons\/d1fe2742/);
    for (const name of ["Energy Resistance", "Digi-Cloak", "Transmutation", "genesis", "Evade"]) {
      expect(plannerEffectIcon(name)).toBeUndefined();
    }
  });

  it("binds each exact name once to a verified SVG of the same font character", () => {
    expect(profile.fontSha256).toBe(extension.fontSha256);
    expect(synergies.fontSha256).toBe(extension.fontSha256);
    const glyphs = new Map([
      ...original.icons.filter(row => row.status === "verified"),
      ...extension.glyphs.filter(row => row.status === "verified"),
      ...synergies.glyphs.map(row => ({ ...row, glyph: row.texture })),
    ].map(row => [row.src, row] as const));
    const seen = new Set<string>();
    for (const [glyph, src, names] of plannerEffectGlyphs) {
      const row = glyphs.get(src);
      expect(row?.glyph).toBe(glyph);
      const svg = readFileSync("web/public" + src);
      expect(createHash("sha256").update(svg).digest("hex")).toBe(row?.sha256);
      for (const name of names) {
        expect(seen.has(name)).toBe(false);
        seen.add(name);
        expect(plannerEffectIcon(name)).toBe(src);
      }
    }
    expect(seen.size).toBe(79);
  });
});
