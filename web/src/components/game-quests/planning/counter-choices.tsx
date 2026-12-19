"use client";

import { useMemo, useState } from "react";
import { ChevronRight, Search, Sparkles, Star, Users } from "lucide-react";
import type { RunChampion } from "@/lib/explorer-quest-runs/types";
import { ChampionGrid } from "./champion-grid";
import { counterGroups, type CounterRow } from "./counter-list";
import { PickSources } from "./counter-summary";
import type { Planner } from "./use-run-planner";
import c from "./counter-choices.module.css";
import s from "./plan.module.css";

export function CounterChoices({planner,champions,browse}:{
  planner:Planner;
  champions:ReadonlyMap<number,RunChampion>;
  browse:()=>void;
}) {
  const {canEdit,focused} = planner;
  const [preview,setPreview] = useState<number | null>(null);
  const {recommended,featured,popular,alternatives,named,owned,total,hasRoster} = useMemo(
    () => counterGroups(planner,champions),[planner,champions]);
  if (!focused || (!named.length && !hasRoster)) return null;
  const guided = planner.guidance.has(focused.id);
  const usage = named.some(row => row.players);

  function grid(rows:CounterRow[], label:string) {
    return <ChampionGrid rows={rows} label={label} planner={planner} kind="counter"
      preview={preview} setPreview={setPreview} total={total}/>;
  }

  return <section className={c.choices} aria-label="Counter choices">
    <header>
      <h3>{named.length ? "Counter picks" : "Your counters"}</h3>
      {!usage && <PickSources rows={named} guided={guided} compact/>}
      {hasRoster && <button type="button" className={c.browse} disabled={!canEdit} onClick={browse}
        aria-label={`Browse my roster · ${owned} eligible ${owned === 1 ? "champion" : "champions"}`}>
        <Search size={14}/>My roster · {owned}<ChevronRight size={14}/>
      </button>}
    </header>
    {usage && <PickSources rows={named} guided={guided} total={total}/>}
    {hasRoster && !owned && <p className={s.subtle}>No owned copies are eligible. Open My roster to see why.</p>}
    {recommended.length > 0 && <>
      <h4 className={c.recommended}><Star size={14}/>Recommended
        {hasRoster && <small>{recommended.filter(row => row.champion.owned.length).length} of {recommended.length} owned</small>}
      </h4>
      {grid(recommended,"Recommended counters")}
    </>}
    {featured.length > 0 && <>
      <h4 className={c.featured}><Sparkles size={14}/>Featured</h4>
      {grid(featured,"Featured picks")}
    </>}
    {popular.length > 0 && <>
      <h4 className={c.popular}><Users size={14}/>Popular picks</h4>
      {grid(popular,"Popular picks")}
    </>}
    {alternatives.length > 0 && <>
      {!!named.length && <h4>From my roster</h4>}
      {grid(alternatives.slice(0,named.length ? 4 : 8),"From my roster")}
    </>}
  </section>;
}
