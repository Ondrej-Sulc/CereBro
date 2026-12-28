import type { MasteryRequirement } from "./types";
import { MASTERIES } from "./mastery-catalog";

const catalog = new Map(MASTERIES.map(node => [node.id, node]));

export function parseMasteryRequirements(input: unknown): MasteryRequirement[] {
  const seen = new Set<string>();
  if (!Array.isArray(input) || input.length > catalog.size) throw new Error("Invalid mastery requirements.");
  return input.map(rule => {
    const { id, rank, mode } = rule ?? {};
    const node = catalog.get(id);
    if (!node || seen.has(id) || !Number.isInteger(rank) ||
        (mode !== "disabled" && mode !== "required" && mode !== "recommended") ||
        (mode === "disabled" ? rank !== 0 : rank < 1 || rank > node.maxRank)) {
      throw new Error("Invalid mastery requirement.");
    }
    seen.add(id);
    return { id, rank, mode };
  });
}

export function readMasteryRequirements(input: unknown) {
  try { return parseMasteryRequirements(input); } catch { return []; }
}

export function describeRule(rule: MasteryRequirement) {
  const node = catalog.get(rule.id)!;
  const rank = rule.mode === "disabled" ? "off" : "R" + rule.rank + (rule.rank < node.maxRank ? "+" : "");
  return node.name + " " + rank + (rule.mode === "recommended" ? " (recommended)" : "");
}
