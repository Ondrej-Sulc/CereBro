import type { MasteryRequirement } from "@cerebro/core/data/war-planning/types";
import { parentById } from "./paths";
import type { MasteryPreset } from "./types";
import { DEFAULT_MASTERY_BUDGET, validateMasteries } from "./validation";
import { MASTERIES } from "./catalog";

export type { MasteryRequirement };
export type AttackSetup = Pick<MasteryPreset, "slot" | "name" | "ranks">;
export type MasteryFight = { node: number; battlegroup: number; masteryRequirements?: MasteryRequirement[] };
export type WarMasteryData = {
  setups: (AttackSetup & { playerId: string })[];
  assignments: (MasteryFight & { playerId: string })[];
};

export { parseMasteryRequirements, readMasteryRequirements, describeRule } from "@cerebro/core/data/war-planning/mastery-rules";

export function checkRank(rule: MasteryRequirement, setup: AttackSetup) {
  const rank = setup.ranks[rule.id];
  if (rank == null) return "unknown";
  return (rule.mode === "disabled" ? rank === 0 : rank >= rule.rank) ? "met" : "miss";
}

// Saved setups can be unfinished plans or partial imports. Only the game-wide
// ceiling is shared across devices. A lower editor budget is local to the player.
function setupWarning({ ranks }: AttackSetup) {
  const { remaining, total, issues } = validateMasteries(ranks);
  if (remaining < 0) return total + " points allocated, above the " + DEFAULT_MASTERY_BUDGET + "-point limit.";
  const issue = issues[0];
  if (!issue) return;
  const node = MASTERIES.find(m => m.id === issue.id)!;
  if (issue.prerequisiteId) {
    const parent = MASTERIES.find(m => m.id === issue.prerequisiteId)!;
    return node.name + " requires " + parent.name + (ranks[parent.id] == null ? " (rank unknown)." : " (rank 0).");
  }
  return node.name + " needs " + issue.required + " earlier " + node.tree + " points (" + issue.available + " recorded).";
}

export function checkWarMasteries(fights: MasteryFight[], setups: AttackSetup[]) {
  const rules = fights.flatMap(f => (f.masteryRequirements ?? []).map(rule => ({
    ...rule, node: f.node, battlegroup: f.battlegroup,
  })));
  if (!rules.length) return { status: "none" } as const;
  const required = rules.filter(rule => rule.mode !== "recommended");
  const optional = rules.filter(rule => rule.mode === "recommended");
  // A disabled prerequisite also rules out its descendants, even on another node.
  const disabled = new Map(required.filter(r => r.mode === "disabled").map(r => [r.id, r]));
  for (const rule of required) {
    if (rule.mode !== "required") continue;
    for (let id: string | undefined = rule.id; id; id = parentById.get(id)) {
      const off = disabled.get(id);
      if (off) return { status: "conflict", conflict: [off, rule] } as const;
    }
  }

  if (!setups.length) return { status: "empty" } as const;
  const warnings: { slot: number; reason: string }[] = [];
  const candidates = setups.flatMap(setup => {
    const reason = setupWarning(setup);
    if (reason) {
      warnings.push({ slot: setup.slot, reason });
      return [];
    }
    const misses = required.filter(r => checkRank(r, setup) === "miss");
    const unknown = required.filter(r => checkRank(r, setup) === "unknown");
    const preferences = optional.filter(r => checkRank(r, setup) === "met").length;
    return [{ setup, misses, unknown, preferences }];
  }).sort((a, b) => a.misses.length - b.misses.length || a.unknown.length - b.unknown.length ||
    b.preferences - a.preferences || a.setup.slot - b.setup.slot);

  const best = candidates[0];
  if (!best) return { status: "unverified", warnings } as const;
  if (!required.length && !best.preferences) return { status: "optional" } as const;
  if (best.misses.length) {
    const split = required.every(rule => candidates.some(({ setup }) => checkRank(rule, setup) === "met"));
    return { status: split ? "split" : "miss", ...best } as const;
  }
  if (best.unknown.length) return { status: "unknown", ...best } as const;
  return { status: required.length ? "match" : "suggestion", ...best } as const;
}

export type MasteryCheck = ReturnType<typeof checkWarMasteries> | { status: "loading" | "unavailable" };
