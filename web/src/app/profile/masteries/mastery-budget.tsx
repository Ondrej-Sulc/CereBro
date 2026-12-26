import { useRef, useState, useSyncExternalStore, type RefObject } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronRight, ChevronUp, TriangleAlert, X } from "lucide-react";
import { MASTERIES, type Mastery } from "@/lib/masteries/catalog";
import type { MasteryPreset } from "@/lib/masteries/types";
import { DEFAULT_MASTERY_BUDGET, validateMasteries } from "@/lib/masteries/validation";
import { trees } from "./mastery-tree";
import styles from "./mastery-editor.module.css";

const byId = new Map(MASTERIES.map(node => [node.id, node]));
const limits = Array.from({ length: DEFAULT_MASTERY_BUDGET }, (_, i) => DEFAULT_MASTERY_BUDGET - i);
const pointCount = (n: number) => n + (n === 1 ? " point" : " points");

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener("mastery-budget-change", notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener("mastery-budget-change", notify);
  };
}

export function MasteryBudget({ playerId, ranks, onSelect, rankRef, children }: {
  playerId: string;
  ranks: MasteryPreset["ranks"];
  onSelect: (node: Mastery) => void;
  rankRef: RefObject<HTMLSelectElement | null>;
  children: string;
}) {
  const storageKey = "cerebro:mastery-budget:" + playerId;
  const [sessionLimit, setSessionLimit] = useState<number>();
  const focusRank = useRef(false);
  const storedLimit = useSyncExternalStore(subscribe, () => {
    try {
      const stored = Number(localStorage.getItem(storageKey));
      return limits.includes(stored) ? stored : DEFAULT_MASTERY_BUDGET;
    } catch { return DEFAULT_MASTERY_BUDGET; }
  }, () => DEFAULT_MASTERY_BUDGET);
  const budget = sessionLimit ?? storedLimit;

  function changeBudget(value: number) {
    try {
      localStorage.setItem(storageKey, String(value));
      window.dispatchEvent(new Event("mastery-budget-change"));
      setSessionLimit(undefined);
    } catch { setSessionLimit(value); }
  }

  const { total, remaining, issues } = validateMasteries(ranks, budget);
  const recorded = MASTERIES.filter(node => ranks[node.id] != null).length;
  const summary = remaining < 0 ? -remaining + " over" : remaining + " left";
  const warnings = issues.length + Number(remaining < 0);
  const breakdown = trees.map(tree => ({
    ...tree,
    points: MASTERIES.reduce((sum, node) => sum + (node.tree === tree.name ? ranks[node.id] ?? 0 : 0), 0),
  }));
  const meter = <span aria-hidden="true" className={styles.meter}>
    {breakdown.map(({ name, points }) =>
      <span key={name} data-tree={name} style={{ width: points / Math.max(budget, total) * 100 + "%" }} />)}
  </span>;

  return <div role="status">
    <Dialog.Root>
      <Dialog.Trigger className={styles.budget} data-warning={warnings > 0}
        aria-label={`Point budget, ${total} of ${budget} points, ${summary}` +
          (warnings ? ", " + warnings + (warnings === 1 ? " warning" : " warnings") : "")}>
        <span>
          <strong>{total} / {budget}</strong>
          <span>{summary}</span>
          {warnings > 0 && <TriangleAlert size={15} aria-hidden="true" />}
          <ChevronUp size={14} aria-hidden="true" />
        </span>
        {meter}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.backdrop} />
        <Dialog.Content className={styles.budgetDialog} onCloseAutoFocus={event => {
          if (!focusRank.current || !rankRef.current) return;
          event.preventDefault();
          focusRank.current = false;
          rankRef.current.focus();
        }}>
          <div className={styles.line}>
            <Dialog.Title>Point budget</Dialog.Title>
            <Dialog.Close aria-label="Close point budget"><X size={20} /></Dialog.Close>
          </div>
          <Dialog.Description>
            {recorded} of {MASTERIES.length} ranks recorded. {recorded < MASTERIES.length && "Unknown ranks don’t count toward the total."}
          </Dialog.Description>
          <div className={styles.totals} data-over={remaining < 0}>
            <strong>{total} / {budget} points</strong><span>{summary}</span>
          </div>
          {meter}
          <div className={styles.breakdown}>
            {breakdown.map(({ name, Icon, points }) => <div data-tree={name} key={name}>
              <Icon size={16} /><strong>{points}</strong><span>{name}</span>
            </div>)}
          </div>
          <label className={styles.limit}>
            <span>Available points<small>For this profile on this device</small></span>
            <select value={budget} onChange={event => changeBudget(Number(event.target.value))} aria-label="Available points">
              {limits.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          {warnings > 0 && <section className={styles.warnings}>
            <h3><TriangleAlert size={16} /> Check this setup</h3>
            {remaining < 0 && <p>Refund {pointCount(-remaining)} to fit your budget.</p>}
            {issues.map(({ id, kind, required, available, prerequisiteId }) => {
              const node = byId.get(id)!;
              const target = byId.get(prerequisiteId ?? id)!;
              return <Dialog.Close key={kind + id} data-tree={node.tree} onClick={() => {
                focusRank.current = true;
                onSelect(target);
              }}>
                <span className={styles.symbol} aria-hidden="true" style={{ maskImage: "url(/masteries/" + target.id + ".svg)" }} />
                <span>{kind === "prerequisite"
                  ? <>Add a point to <strong>{target.name}</strong> before {node.name}.</>
                  : <><strong>{node.name}</strong> needs {required} points in earlier {node.tree} masteries. You have {available}.</>}
                </span>
                <ChevronRight size={16} />
              </Dialog.Close>;
            })}
            <small>You can still save this setup and finish it later.</small>
          </section>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
    <p>{children}</p>
  </div>;
}
