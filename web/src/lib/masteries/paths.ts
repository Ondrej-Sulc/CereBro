import type { Mastery } from "./catalog";

// Visible lines in the game, ordered left to right. These do not enforce unlock rules.
export const MASTERY_PATHS: Record<Mastery["tree"], readonly (readonly [string, string])[]> = {
  Offense: [
    ["strength", "greater-strength"],
    ["greater-strength", "pierce"],
    ["greater-strength", "courage"],
    ["pierce", "lesser-precision"],
    ["pierce", "lesser-cruelty"],
    ["lesser-precision", "precision"],
    ["lesser-cruelty", "cruelty"],
    ["extended-fury", "enhanced-fury"],
    ["glass-cannon", "recoil"],
    ["recoil", "liquid-courage"],
    ["recoil", "double-edge"],
    ["despair", "deep-wounds"],
    ["despair", "unfazed"],
    ["deep-wounds", "assassin"],
  ],
  Defense: [
    ["vitality", "greater-vitality"],
    ["greater-vitality", "salve"],
    ["greater-vitality", "energy-resistance"],
    ["greater-vitality", "block-proficiency"],
    ["salve", "recovery"],
    ["energy-resistance", "physical-resistance"],
    ["block-proficiency", "perfect-block"],
    ["perfect-block", "stand-your-ground"],
    ["willpower", "coagulate"],
    ["willpower", "inequity"],
    ["coagulate", "suture"],
    ["inequity", "resonate"],
  ],
  Proficiencies: [
    ["wisdom", "intelligence"],
    ["pittance", "prosperity"],
    ["parry", "limber"],
    ["limber", "stupefy"],
    ["limber", "petrify"],
    ["limber", "dexterity"],
    ["petrify", "pacify"],
  ],
};
