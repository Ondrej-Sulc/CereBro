import type { Mastery } from "./catalog";
import type { MasteryPreset } from "./types";

// Visible lines in the game, ordered left to right. Each child has one direct parent.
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

export const parentById: ReadonlyMap<string, string> = new Map(Object.values(MASTERY_PATHS).flat().map(([from, to]) => [to, from]));

type Ranks = MasteryPreset["ranks"];
export type MasteryDraft = {
  ranks: Ranks;
  allocation?: { id: string; before: Ranks; added: number };
  removal?: { id: string; before: Ranks; refunded: number; tree?: Mastery["tree"] };
};

function dependsOn(child: string, ancestor: string) {
  for (let parent = parentById.get(child); parent; parent = parentById.get(parent)) {
    if (parent === ancestor) return true;
  }
  return false;
}

// Only manual increases spend points on the path. Imports can be partial.
export function editMasteryRank(draft: MasteryDraft, id: string, value: number | undefined): MasteryDraft {
  const { ranks, allocation } = draft;
  if (value === ranks[id]) return draft;
  const next = { ...ranks };
  if (value == null) delete next[id];
  else next[id] = value;

  // An unknown rank is not a request to refund points. Follow the catalog
  // through gaps in partial imports without creating ranks for missing nodes.
  if (value === 0 && ranks[id] > 0) {
    let refunded = ranks[id];
    for (const [child, rank] of Object.entries(ranks)) {
      if (rank > 0 && dependsOn(child, id)) {
        next[child] = 0;
        refunded += rank;
      }
    }
    if (refunded > ranks[id]) return { ranks: next, removal: { id, before: ranks, refunded } };
  }

  if (value && value > (ranks[id] ?? 0)) {
    let added = 0;
    for (let parent = parentById.get(id); parent; parent = parentById.get(parent)) {
      if (!next[parent]) {
        next[parent] = 1;
        added++;
      }
    }
    if (added) return { ranks: next, allocation: { id, before: ranks, added } };
  }
  // Keep the entire path reversible while fine-tuning the same mastery.
  return { ranks: next, allocation: allocation?.id === id ? allocation : undefined };
}
