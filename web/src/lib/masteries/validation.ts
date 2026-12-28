import { MASTERIES } from "./catalog";
import { parentById } from "./paths";
import type { MasteryPreset } from "./types";

export const DEFAULT_MASTERY_BUDGET = 61;

export type MasteryIssue = {
  id: string;
  kind: "prerequisite" | "spend";
  required: number;
  available: number;
  prerequisiteId?: string;
};

// Kabam Academy rank 1 requirements. Each path requires one rank in its
// parent. Process reqClassSpend in ascending order within each tree.
const gates = [
  { tree: "Offense", required: 4, roots: ["extended-fury"] },
  { tree: "Offense", required: 15, roots: ["pure-skill", "mutagenesis", "glass-cannon", "despair"] },
  { tree: "Defense", required: 15, roots: ["collar-tech", "serum-science", "willpower"] },
  {
    tree: "Proficiencies", required: 11,
    roots: [
      "mystic-dispersion", "cosmic-awareness", "detect-cosmic", "detect-skill", "detect-mutant",
      "detect-tech", "detect-science", "detect-mystic", "scouter-lens",
    ],
  },
] as const;
const gatedRoots = new Set<string>(gates.flatMap(gate => gate.roots));

export function branchMinimum(root: string) {
  return gates.find(gate => gate.roots.some(id => id === root))?.required;
}

export function validateMasteries(ranks: MasteryPreset["ranks"], budget = DEFAULT_MASTERY_BUDGET) {
  const { total, issues } = checkPaths(ranks);
  return { total, remaining: budget - total, issues };
}

// Show the unlock cost on selection, even before investing in this branch.
export function masteryRequirement(id: string, ranks: MasteryPreset["ranks"]) {
  let root = id;
  for (let parent = parentById.get(id); parent; parent = parentById.get(parent)) {
    if (ranks[id] && !ranks[parent]) return "Add a point to " + MASTERIES.find(node => node.id === parent)!.name + " first.";
    root = parent;
  }
  if (!gatedRoots.has(root)) return;
  const { unmet } = checkPaths(ranks);
  const gate = unmet.get(root);
  if (!gate) return;
  const needed = gate.required - gate.available;
  return `Spend ${needed} more ${needed === 1 ? "point" : "points"} in earlier ${gate.tree} masteries to unlock this branch.`;
}

function checkPaths(ranks: MasteryPreset["ranks"]) {
  let total = 0;
  const issues: MasteryIssue[] = [];
  const missing = new Set<string>();
  const reachable = { Offense: 0, Defense: 0, Proficiencies: 0 };
  const pending = new Map<string, number>();
  const unmet = new Map<string, { tree: string; required: number; available: number }>();

  for (const { id, tree } of MASTERIES) {
    const rank = ranks[id] ?? 0;
    if (rank <= 0) continue;
    total += rank;

    let root = id;
    while (ranks[root]) {
      const parent = parentById.get(root);
      if (!parent) break;
      root = parent;
    }
    if (!ranks[root]) {
      if (!missing.has(root)) {
        issues.push({ id, kind: "prerequisite", prerequisiteId: root, required: 1, available: 0 });
        missing.add(root);
      }
      continue;
    }

    // Hold each gated branch, including descendants, until its threshold is met.
    if (gatedRoots.has(root)) pending.set(root, (pending.get(root) ?? 0) + rank);
    else reachable[tree] += rank;
  }

  for (const { tree, required, roots } of gates) {
    const id = roots.find(root => pending.has(root));
    const available = reachable[tree];
    if (available < required) {
      for (const root of roots) unmet.set(root, { tree, required, available });
      if (id) issues.push({ id, kind: "spend", required, available });
    } else {
      for (const root of roots) reachable[tree] += pending.get(root) ?? 0;
    }
  }

  return { total, issues, unmet };
}
