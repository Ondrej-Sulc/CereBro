"use client";

import { useId, useMemo, useState, type RefObject } from "react";
import { BookOpen, ChevronDown, ChevronRight, Search, Sparkles, Star, Users } from "lucide-react";
import type { RunChampion } from "@/lib/explorer-quest-runs/types";
import { ChampionGrid } from "./champion-grid";
import { counterGroups, type CounterRow } from "./counter-list";
import { PickSources } from "./counter-summary";
import type { Planner } from "./use-run-planner";
import c from "./counter-choices.module.css";
import s from "./plan.module.css";

// Omitted counts can mean an unpublished fight or a privacy threshold.
// Neither tells us how many people actually used a particular champion.
function missingPicks(hasGuide:boolean,recommended:boolean,featured:boolean,usage:boolean) {
  if (!recommended) {
    const source = hasGuide ? "recommendations" : "guide";
    return `No ${source}${usage ? "" : " or published usage"} for this fight.`;
  }
  if (!usage) return featured ? "No usage published for this fight." : "No featured picks or usage published.";
  return null;
}

export function CounterChoices({planner,champions,browse,trigger,preview,setPreview}:{
  planner:Planner;
  champions:ReadonlyMap<number,RunChampion>;
  browse?:(ownedOnly:boolean)=>void;
  trigger:RefObject<HTMLButtonElement | null>;
  preview:number | null;
  setPreview:(id:number | null)=>void;
}) {
  const {canEdit,focused} = planner;
  const [allPopular,setAllPopular] = useState(false);
  const popularId = useId();
  const {recommended,featured,popular,alternatives,named,owned,total,classicSnapshotAt,hasRoster} = useMemo(
    () => counterGroups(planner,champions),[planner,champions]);
  if (!focused || (planner.readOnly && !named.length)) return null;
  const guided = planner.guidance.has(focused.id);
  const usage = named.some(row => row.players);
  const marked = named.some(row => row.featured);
  const dated = classicSnapshotAt && (usage || marked);
  const missing = missingPicks(!!planner.advice || !!planner.guidance.size,!!recommended.length,marked,usage);
  const ownedPicks = recommended.filter(row => row.champion.owned.length);
  const eligiblePicks = ownedPicks.filter(row => row.owned).length;
  const alternative = !recommended.length && planner.variants.find(variant =>
    variant.key !== planner.advice?.key && variant.encounters[focused.id]?.counterIds.some(id => champions.has(id)));

  function grid(rows:CounterRow[], label:string, id?:string) {
    return <ChampionGrid id={id} rows={rows} label={label} planner={planner} kind="counter"
      preview={preview} setPreview={setPreview} total={total}/>;
  }

  return <section className={c.choices} aria-label="Counter choices">
    {(browse || planner.readOnly) && <header>
      <h3>{browse ? "Choose counter" : "Counter picks"}</h3>
      {!usage && !dated && <PickSources rows={named} guided={guided} compact/>}
      {browse && <button ref={trigger} type="button" className={c.browse} disabled={!canEdit} onClick={() => browse(owned > 0)}
        aria-label={owned ? `Browse my roster · ${owned} eligible ${owned === 1 ? "champion" : "champions"}` : "Browse all champions"}>
        <Search size={14}/>{owned ? `My roster · ${owned}` : "Browse all"}<ChevronRight size={14}/>
      </button>}
    </header>}
    {(usage || dated || (!browse && !planner.readOnly)) && <PickSources rows={named} guided={guided} total={total} classicSnapshotAt={classicSnapshotAt}/>}
    {missing && <p className={s.subtle}>{missing}</p>}
    {alternative && <button type="button" className={c.otherGuide} disabled={planner.busy}
      aria-label={`Show picks from ${alternative.title}`} onClick={() => planner.chooseAdvice(alternative.key)}>
      <BookOpen size={15}/>Show picks from {alternative.title}<ChevronRight size={14}/>
    </button>}
    {hasRoster && !owned && <p className={s.subtle}>No owned copies are eligible. You can still plan with other champions.</p>}
    {recommended.length > 0 && <>
      <h4 className={c.recommended}><Star size={14}/>Recommended
        {hasRoster && <small>{ownedPicks.length} of {recommended.length} owned
          {eligiblePicks < ownedPicks.length && ` · ${eligiblePicks} eligible`}
        </small>}
      </h4>
      {grid(recommended,"Recommended counters")}
    </>}
    {featured.length > 0 && <>
      <h4 className={c.featured}><Sparkles size={14}/>Featured</h4>
      {grid(featured,"Featured picks")}
    </>}
    {popular.length > 0 && <>
      <h4 className={c.popular}><Users size={14}/>Popular picks
        {popular.length > 4 && <button type="button" className={c.morePopular}
          aria-controls={popularId} aria-expanded={allPopular}
          aria-label={allPopular ? "Show fewer popular picks" : `Show all ${popular.length} popular picks`}
          onClick={() => {
            if (allPopular && popular.slice(4).some(row => row.champion.id === preview)) setPreview(null);
            setAllPopular(!allPopular);
          }}>
          {allPopular ? "Show fewer" : `Show all ${popular.length}`}<ChevronDown size={14}/>
        </button>}
      </h4>
      {grid(allPopular ? popular : popular.slice(0,4),"Popular picks",popularId)}
    </>}
    {!named.length && alternatives.length > 0 && grid(alternatives.slice(0,4),"From my roster")}
  </section>;
}
