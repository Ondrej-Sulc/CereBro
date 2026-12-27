import { useState } from "react";
import { ChevronDown, LockKeyholeOpen } from "lucide-react";
import type { Mastery } from "@/lib/masteries/catalog";
import type { MasteryPreset } from "@/lib/masteries/types";
import { resources, unlockCosts, type UnlockCost } from "@/lib/masteries/unlock-costs";
import { masteryUnlockPlan } from "@/lib/masteries/unlocks";
import { branchMinimum } from "@/lib/masteries/validation";
import styles from "./mastery-unlocks.module.css";

function price(cost: UnlockCost) {
  const items = (Object.keys(cost) as (keyof UnlockCost)[]).map(key => {
    const quantity = cost[key]!;
    if (key === "units") return quantity + (quantity === 1 ? " Unit" : " Units");
    if (key === "carbonadium" || key === "stony") {
      return quantity + " " + resources[key] + (quantity === 1 ? " Core" : " Cores");
    }
    return quantity + " × " + resources[key];
  });
  if (!items.length) return "No unlock fee";
  return items.map((item, index) => <span className={styles.item} key={item}>{index > 0 && " + "}{item}</span>);
}

export function MasteryUnlocks({ node, presets = [] }: { node: Mastery; presets?: readonly MasteryPreset[] }) {
  const [target, setTarget] = useState(1);
  const [useSaved, setUseSaved] = useState(false);
  const { steps, total, level } = masteryUnlockPlan(node, target, useSaved ? presets : []);
  const minimum = branchMinimum(steps[0].id);
  const hasSaved = steps.some(step => presets.some(p => p.ranks[step.id] > 0));

  return <details className={styles.unlocks}>
    <summary>
      <LockKeyholeOpen size={15} aria-hidden />
      Rank 1 unlock
      <strong>{price(unlockCosts[node.id][0][1])}</strong>
      <ChevronDown size={16} aria-hidden />
    </summary>
    <div className={styles.plan}>
      <div className={styles.heading}>
        <div>
          <h3>{node.name}</h3>
          <p>Summoner level {level}{minimum && <> · {minimum} points in earlier {node.tree} masteries</>}</p>
        </div>
        <label>
          <select aria-label="Target unlock rank" value={target} onChange={event => setTarget(Number(event.target.value))}>
            {Array.from({ length: node.maxRank }, (_, i) =>
              <option key={i} value={i + 1}>To rank {i + 1}</option>)}
          </select>
          <ChevronDown size={15} aria-hidden />
        </label>
      </div>
      {hasSaved && <label className={styles.saved}>
        <input type="checkbox" checked={useSaved} onChange={event => setUseSaved(event.target.checked)} />
        Count ranks in saved setups as unlocked
      </label>}
      <div aria-live="polite">
        <ol aria-label="Unlock path">
          {steps.map(step => <li key={step.id + step.rank}>
            <span>{step.name} <small>R{step.rank}</small></span>
            <span data-muted={step.covered || !Object.keys(step.cost).length}>
              {step.covered ? "Already unlocked" : price(step.cost)}
            </span>
          </li>)}
        </ol>
        <div className={styles.total}>
          <span>{useSaved && hasSaved ? "Still needed" : "Path total"}</span>
          <strong>{price(total)}</strong>
        </div>
      </div>
      <p>One-time unlocks only. Excludes point allocation{minimum ? " and the earlier masteries you choose to meet the point requirement" : ""}.</p>
    </div>
  </details>;
}
