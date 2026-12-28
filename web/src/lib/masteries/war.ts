import type { MasteryRequirement } from "@cerebro/core/data/war-planning/types";
import { parentById } from "./paths";
import type { MasteryPreset } from "./types";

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

export function checkWarMasteries(fights: MasteryFight[], setups: AttackSetup[]) {
  const rules = fights.flatMap(f => (f.masteryRequirements ?? []).map(rule => ({
    ...rule, node: f.node, battlegroup: f.battlegroup,
  })));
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

  const candidates = setups.map(setup => {
    const misses = required.filter(r => checkRank(r, setup) === "miss");
    const unknown = required.filter(r => checkRank(r, setup) === "unknown");
    const preferences = optional.filter(r => checkRank(r, setup) === "met").length;
    return { setup, misses, unknown, preferences };
  }).sort((a, b) => a.misses.length - b.misses.length || a.unknown.length - b.unknown.length ||
    b.preferences - a.preferences || a.setup.slot - b.setup.slot);

  const best = candidates[0];
  if (!rules.length) return { status: "none" } as const;
  if (!best) return { status: "empty" } as const;
  if (!required.length && !best.preferences) return { status: "optional" } as const;
  if (best.misses.length) {
    const split = required.every(rule => setups.some(setup => checkRank(rule, setup) === "met"));
    return { status: split ? "split" : "miss", ...best } as const;
  }
  if (best.unknown.length) return { status: "unknown", ...best } as const;
  return { status: required.length ? "match" : "suggestion", ...best } as const;
}

export type MasteryCheck = ReturnType<typeof checkWarMasteries> | { status: "loading" | "unavailable" };
