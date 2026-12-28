import { useState } from "react";
import Image from "next/image";
import { Check, ChevronDown, ListTree, LockKeyholeOpen, ShieldCheck, UserRound } from "lucide-react";
import type { Mastery } from "@/lib/masteries/catalog";
import type { MasteryPreset } from "@/lib/masteries/types";
import { resources, type UnlockCost } from "@/lib/masteries/unlock-costs";
import { masteryUnlockPlan } from "@/lib/masteries/unlocks";
import { branchMinimum } from "@/lib/masteries/validation";
import styles from "./mastery-unlocks.module.css";

function resourceName(key: keyof UnlockCost, quantity: number) {
  if (key === "units") return quantity === 1 ? "Unit" : "Units";
  if (key === "carbonadium" || key === "stony") {
    return resources[key] + (quantity === 1 ? " Core" : " Cores");
  }
  return resources[key];
}

function Price({ cost, named = false }: { cost: UnlockCost; named?: boolean }) {
  const keys = Object.keys(cost) as (keyof UnlockCost)[];
  if (!keys.length) return "No unlock fee";
  return <span className={named ? styles.resources : styles.price}>
    {keys.map((key, index) => {
      const quantity = cost[key]!;
      const name = resourceName(key, quantity);
      return <span className={styles.item} key={key} title={name}>
        {index > 0 && <span className="sr-only"> + </span>}
        <Image unoptimized src={`/masteries/resources/${key}.webp`} width={40} height={40} alt="" />
        <span><b>{quantity}</b><span className={named ? styles.name : "sr-only"}> {name}</span></span>
      </span>;
    })}
  </span>;
}

type Props = { node: Mastery; rank?: number; presets?: readonly MasteryPreset[] };

export function MasteryUnlocks({ node, rank, presets = [] }: Props) {
  const [previewRank, setPreviewRank] = useState<number>();
  const [useSaved, setUseSaved] = useState(false);
  const target = previewRank ?? Math.max(1, rank ?? 1);
  const { steps, total, level } = masteryUnlockPlan(node, target, useSaved ? presets : []);
  const minimum = branchMinimum(steps[0].id);
  const hasSaved = steps.some(step => presets.some(p => p.ranks[step.id] > 0));
  const credit = useSaved && hasSaved;
  const covered = steps.every(step => step.covered);
  const hasPrerequisites = steps[0].id !== node.id;

  return <details className={styles.unlocks}>
    <summary>
      <LockKeyholeOpen size={17} aria-hidden />
      <span>Unlock costs<small>{credit ? "Remaining" : "Total"} to rank {target}</small></span>
      <strong>{covered ? "Already unlocked" : <Price cost={total} />}</strong>
      <ChevronDown size={18} aria-hidden />
    </summary>
    <div className={styles.estimate}>
      <div className={styles.heading}>
        <span>{credit ? "Still needed" : hasPrerequisites ? "Total with prerequisites" : "Total to unlock"}</span>
        <label>
          <select aria-label="Target unlock rank" value={target} onChange={event => setPreviewRank(Number(event.target.value))}>
            {Array.from({ length: node.maxRank }, (_, i) =>
              <option key={i} value={i + 1}>Rank {i + 1}</option>)}
          </select>
          <ChevronDown size={16} aria-hidden />
        </label>
      </div>
      <div className={styles.amount} aria-live="polite" aria-atomic="true">
        {covered ? <span className={styles.done}><Check size={18} aria-hidden />Already unlocked</span> : <Price cost={total} named />}
      </div>
      {hasSaved && <label className={styles.saved}>
        Treat saved ranks as unlocked
        <input type="checkbox" role="switch" checked={credit} onChange={event => setUseSaved(event.target.checked)} />
      </label>}
    </div>
    <div className={styles.requirements}>
      <span><UserRound size={16} aria-hidden />Summoner level {level}</span>
      {!!minimum && <span><ListTree size={16} aria-hidden />{minimum} points in earlier {node.tree} masteries</span>}
    </div>
    <details className={styles.breakdown}>
      <summary>Cost breakdown<ChevronDown size={17} aria-hidden /></summary>
      <ol aria-label="Unlock path">
        {steps.map(step => <li key={step.id + step.rank} data-muted={step.covered}>
          <span>{step.name} <small>Rank {step.rank}</small></span>
          {step.covered
            ? <span className={styles.done}><ShieldCheck size={16} aria-hidden />Unlocked</span>
            : <Price cost={step.cost} />}
        </li>)}
      </ol>
      <p>One-time unlocks only. Excludes point allocation{minimum ? " and any extra masteries needed to meet the point requirement" : ""}.</p>
    </details>
  </details>;
}
