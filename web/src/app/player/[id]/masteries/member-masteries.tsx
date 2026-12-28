"use client";

import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { MasteryTree } from "@/app/profile/masteries/mastery-tree";
import styles from "@/app/profile/masteries/mastery-editor.module.css";
import { MASTERIES } from "@/lib/masteries/catalog";
import type { MasteryPreset } from "@/lib/masteries/types";

type SavedSetup = Pick<MasteryPreset, "slot" | "name" | "isDefense" | "ranks" | "updatedAt">;

const savedDate = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

export function MemberMasteries({ setups }: { setups: SavedSetup[] }) {
  const preferred = setups.find(setup => setup.isDefense) ?? setups[0];
  const [slot, setSlot] = useState(preferred.slot);
  const current = setups.find(setup => setup.slot === slot) ?? preferred;
  const [selected, select] = useState(() => MASTERIES.find(node => current.ranks[node.id]) ?? MASTERIES[0]);
  const points = MASTERIES.reduce((sum, node) => sum + (current.ranks[node.id] ?? 0), 0);

  return <div className={styles.editor}>
    {setups.length > 1 && <div role="group" aria-label="Saved setups" className={styles.slots}
      style={{ gridTemplateColumns: `repeat(${setups.length}, minmax(0, 1fr))` }}>
      {setups.map(setup => (
        <button key={setup.slot} aria-pressed={current.slot === setup.slot} data-defense={setup.isDefense}
          onClick={() => setSlot(setup.slot)}>
          <span>Setup {setup.slot}{setup.isDefense && <ShieldCheck size={16} aria-label="AW defense" />}</span>
          <strong>{setup.name}</strong>
        </button>
      ))}
    </div>}
    <div className="my-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1" aria-live="polite">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{current.name}</h2>
        {current.isDefense && <span className="inline-flex items-center gap-1 text-sm text-sky-200">
          <ShieldCheck size={16} aria-hidden="true" /> AW defense
        </span>}
      </div>
      <p className="text-sm text-slate-400">
        {setups.length === 1 && <>Setup {current.slot} · </>}{points} {points === 1 ? "point" : "points"} · Saved{" "}
        <time dateTime={current.updatedAt}>{savedDate.format(new Date(current.updatedAt))}</time>
      </p>
    </div>
    <MasteryTree selected={selected} select={select} ranks={current.ranks} />
  </div>;
}
