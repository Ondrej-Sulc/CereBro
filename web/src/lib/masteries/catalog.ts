// Kabam Academy Mastery Builder snapshot. See docs/mastery-catalog.md.
export const CATALOG_VERSION = "2026-12-26";

export type Mastery = {
  id: string;
  name: string;
  tree: "Offense" | "Defense" | "Proficiencies";
  maxRank: number;
  frame: "basic" | "bronze" | "silver";
  // Zero-based node position in this tree, with the origin at top left.
  x: number;
  y: number;
};

export const MASTERIES: readonly Mastery[] = [
  { id: "strength", name: "Strength", tree: "Offense", maxRank: 9, frame: "basic", x: 0, y: 3 },
  { id: "greater-strength", name: "Greater Strength", tree: "Offense", maxRank: 9, frame: "basic", x: 2, y: 3 },
  { id: "courage", name: "Courage", tree: "Offense", maxRank: 3, frame: "basic", x: 4, y: 4 },
  { id: "pierce", name: "Pierce", tree: "Offense", maxRank: 3, frame: "bronze", x: 4, y: 2 },
  { id: "lesser-cruelty", name: "Lesser Cruelty", tree: "Offense", maxRank: 5, frame: "basic", x: 6, y: 3 },
  { id: "lesser-precision", name: "Lesser Precision", tree: "Offense", maxRank: 5, frame: "basic", x: 6, y: 1 },
  { id: "cruelty", name: "Cruelty", tree: "Offense", maxRank: 5, frame: "bronze", x: 8, y: 3 },
  { id: "precision", name: "Precision", tree: "Offense", maxRank: 5, frame: "bronze", x: 8, y: 1 },
  { id: "extended-fury", name: "Extended Fury", tree: "Offense", maxRank: 4, frame: "basic", x: 6, y: 6 },
  { id: "enhanced-fury", name: "Enhanced Fury", tree: "Offense", maxRank: 4, frame: "basic", x: 8, y: 6 },
  { id: "pure-skill", name: "Pure Skill", tree: "Offense", maxRank: 5, frame: "bronze", x: 10, y: 2 },
  { id: "mutagenesis", name: "Mutagenesis", tree: "Offense", maxRank: 5, frame: "bronze", x: 10, y: 5 },
  { id: "glass-cannon", name: "Glass Cannon", tree: "Offense", maxRank: 3, frame: "bronze", x: 12, y: 1 },
  { id: "recoil", name: "Recoil", tree: "Offense", maxRank: 3, frame: "silver", x: 14, y: 1 },
  { id: "liquid-courage", name: "Liquid Courage", tree: "Offense", maxRank: 3, frame: "silver", x: 16, y: 0 },
  { id: "double-edge", name: "Double Edge", tree: "Offense", maxRank: 3, frame: "silver", x: 16, y: 2 },
  { id: "despair", name: "Despair", tree: "Offense", maxRank: 3, frame: "silver", x: 12, y: 5 },
  { id: "deep-wounds", name: "Deep Wounds", tree: "Offense", maxRank: 5, frame: "silver", x: 14, y: 4 },
  { id: "unfazed", name: "Unfazed", tree: "Offense", maxRank: 5, frame: "silver", x: 14, y: 6 },
  { id: "assassin", name: "Assassin", tree: "Offense", maxRank: 5, frame: "silver", x: 16, y: 5 },

  { id: "vitality", name: "Vitality", tree: "Defense", maxRank: 9, frame: "basic", x: 0, y: 3 },
  { id: "greater-vitality", name: "Greater Vitality", tree: "Defense", maxRank: 9, frame: "basic", x: 2, y: 3 },
  { id: "block-proficiency", name: "Block Proficiency", tree: "Defense", maxRank: 4, frame: "basic", x: 4, y: 5 },
  { id: "perfect-block", name: "Perfect Block", tree: "Defense", maxRank: 4, frame: "basic", x: 6, y: 5 },
  { id: "energy-resistance", name: "Energy Resistance", tree: "Defense", maxRank: 4, frame: "basic", x: 5, y: 3 },
  { id: "physical-resistance", name: "Physical Resistance", tree: "Defense", maxRank: 4, frame: "bronze", x: 7, y: 3 },
  { id: "stand-your-ground", name: "Stand Your Ground", tree: "Defense", maxRank: 5, frame: "bronze", x: 8, y: 5 },
  { id: "salve", name: "Salve", tree: "Defense", maxRank: 3, frame: "bronze", x: 4, y: 1 },
  { id: "recovery", name: "Recovery", tree: "Defense", maxRank: 3, frame: "bronze", x: 6, y: 1 },
  { id: "collar-tech", name: "Collar Tech", tree: "Defense", maxRank: 5, frame: "bronze", x: 10, y: 2 },
  { id: "serum-science", name: "Serum Science", tree: "Defense", maxRank: 5, frame: "bronze", x: 10, y: 5 },
  { id: "willpower", name: "Willpower", tree: "Defense", maxRank: 3, frame: "silver", x: 12, y: 1 },
  { id: "coagulate", name: "Coagulate", tree: "Defense", maxRank: 3, frame: "silver", x: 14, y: 0 },
  { id: "suture", name: "Suture", tree: "Defense", maxRank: 3, frame: "silver", x: 16, y: 0 },
  { id: "inequity", name: "Inequity", tree: "Defense", maxRank: 3, frame: "silver", x: 14, y: 2 },
  { id: "resonate", name: "Resonate", tree: "Defense", maxRank: 3, frame: "silver", x: 16, y: 2 },

  { id: "wisdom", name: "Wisdom", tree: "Proficiencies", maxRank: 3, frame: "basic", x: 0, y: 1 },
  { id: "intelligence", name: "Intelligence", tree: "Proficiencies", maxRank: 5, frame: "bronze", x: 2, y: 1 },
  { id: "pittance", name: "Pittance", tree: "Proficiencies", maxRank: 3, frame: "bronze", x: 6, y: 1 },
  { id: "prosperity", name: "Prosperity", tree: "Proficiencies", maxRank: 3, frame: "bronze", x: 8, y: 1 },
  { id: "limber", name: "Limber", tree: "Proficiencies", maxRank: 5, frame: "basic", x: 2, y: 5 },
  { id: "dexterity", name: "Dexterity", tree: "Proficiencies", maxRank: 3, frame: "bronze", x: 4, y: 7 },
  { id: "parry", name: "Parry", tree: "Proficiencies", maxRank: 3, frame: "bronze", x: 0, y: 5 },
  { id: "petrify", name: "Petrify", tree: "Proficiencies", maxRank: 3, frame: "bronze", x: 5, y: 5 },
  { id: "pacify", name: "Pacify", tree: "Proficiencies", maxRank: 3, frame: "bronze", x: 7, y: 5 },
  { id: "stupefy", name: "Stupefy", tree: "Proficiencies", maxRank: 3, frame: "bronze", x: 4, y: 3 },
  { id: "mystic-dispersion", name: "Mystic Dispersion", tree: "Proficiencies", maxRank: 5, frame: "bronze", x: 10, y: 5 },
  { id: "cosmic-awareness", name: "Cosmic Awareness", tree: "Proficiencies", maxRank: 5, frame: "bronze", x: 10, y: 2 },
  { id: "detect-cosmic", name: "Detect Cosmic", tree: "Proficiencies", maxRank: 3, frame: "bronze", x: 12, y: 3 },
  { id: "detect-skill", name: "Detect Skill", tree: "Proficiencies", maxRank: 3, frame: "bronze", x: 16, y: 3 },
  { id: "detect-mutant", name: "Detect Mutant", tree: "Proficiencies", maxRank: 3, frame: "bronze", x: 15, y: 1 },
  { id: "detect-tech", name: "Detect Tech", tree: "Proficiencies", maxRank: 3, frame: "bronze", x: 13, y: 1 },
  { id: "detect-science", name: "Detect Science", tree: "Proficiencies", maxRank: 3, frame: "bronze", x: 15, y: 5 },
  { id: "detect-mystic", name: "Detect Mystic", tree: "Proficiencies", maxRank: 3, frame: "bronze", x: 13, y: 5 },
  { id: "scouter-lens", name: "Scouter Lens", tree: "Proficiencies", maxRank: 3, frame: "silver", x: 14, y: 3 },
];
