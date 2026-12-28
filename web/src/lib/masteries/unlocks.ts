import { MASTERIES, type Mastery } from "./catalog";
import { parentById } from "./paths";
import type { MasteryPreset } from "./types";
import { unlockCosts, type UnlockCost } from "./unlock-costs";

const byId = new Map(MASTERIES.map(node => [node.id, node]));

// Saved setups can be plans. Only use them when the player opts in.
export function masteryUnlockPlan(node: Mastery, target: number, saved: readonly Pick<MasteryPreset, "ranks">[] = []) {
  const path = [node];
  for (let id = parentById.get(node.id); id; id = parentById.get(id)) {
    path.unshift(byId.get(id)!);
  }

  const total: UnlockCost = {};
  const steps = path.flatMap(({ id, name }) => {
    const highest = Math.max(0, ...saved.map(setup => setup.ranks[id] ?? 0));
    return unlockCosts[id].slice(0, id === node.id ? target : 1).map(([level, cost], index) => {
      const covered = highest > index;
      if (!covered) {
        for (const key of Object.keys(cost) as (keyof UnlockCost)[]) {
          total[key] = (total[key] ?? 0) + cost[key]!;
        }
      }
      return { id, name, rank: index + 1, level, cost, covered };
    });
  });
  return { steps, total, level: Math.max(...steps.map(step => step.level)) };
}
