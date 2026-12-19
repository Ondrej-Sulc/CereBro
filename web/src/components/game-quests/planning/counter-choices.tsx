"use client";

import { useId, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, LockKeyhole, Search } from "lucide-react";
import type { RunChampion, RunPick } from "@/lib/explorer-quest-runs/types";
import { counterPreview } from "./counter-list";
import { CounterSummary, PickSources } from "./counter-summary";
import type { PickCandidate } from "./pick-candidates";
import { championLabel } from "./plan-ui";
import { BlockedCopies, RarityOptions } from "./roster-picker";
import type { Planner } from "./use-run-planner";
import c from "./counter-choices.module.css";
import s from "./plan.module.css";

function CounterOptions({ planner, candidate, picked, currentName, close }: {
  planner:Planner;
  candidate:PickCandidate; picked:RunPick | null; currentName:string; close:()=>void;
}) {
  const [stars,setStars] = useState<number | null>(picked?.championId === candidate.champion.id ? picked.stars : null);
  const [why,setWhy] = useState("");
  const {champion,copies,reason} = candidate;
  const copy = copies.find(c => c.stars === stars && !c.error);
  const unchanged = picked?.championId === champion.id && picked.stars === stars;
  const quickPick = !picked && copies.some(c => c.owned && !c.error && !c.outside);
  const prefight = planner.focused && planner.selections[planner.focused.id]?.prefight;
  const losesPrefight = planner.pairedPrefight && prefight &&
    (prefight.championId !== champion.id || (copy && prefight.stars !== copy.stars));
  function assign(stars:number) {
    if (!planner.canEdit) return;
    planner.pick("counter",{championId:champion.id,stars});
    close();
  }
  const confirm = picked ? `Replace ${currentName}` : `Use ${champion.name} as counter`;
  return <div className={s.counterOptions} role="group" aria-label={`Counter options for ${champion.name}`}>
    {reason ? <BlockedCopies row={candidate}/> : <>
      <strong>{quickPick ? "Tap an owned copy to pick it" : "Choose a rarity for "+champion.name}</strong>
      <RarityOptions copies={copies} label={champion.name} selectedStars={stars}
        onChoose={value => {
          const selected = copies.find(c => c.stars === value);
          if (!selected || selected.error) return;
          if (!picked && selected.owned && !selected.outside) { assign(value); return; }
          setWhy(""); setStars(value);
        }}
        onBlocked={message => {setWhy(message);setStars(null);}}/>
      {copies.some(c => !c.owned) && <p className={s.subtle}>Manual copies are hypothetical.</p>}
      {copy?.outside && <p className={s.guideHints}>Outside guide · This copy is allowed for your run.</p>}
      {why && <p role="status" className={s.warning}>{why}</p>}
      {losesPrefight && <p role="status" className={s.warning}>Replacing this counter also clears its pre-fight.</p>}
    </>}
    <div className={s.confirmCounter}>
      <button className={s.secondary} type="button" aria-label="Cancel counter change" onClick={close}>Cancel</button>
      {!reason && (!quickPick || copy || why) && <button className={s.primary} type="button" aria-label={confirm}
        disabled={!planner.canEdit || !copy || unchanged} onClick={() => {
          if (!copy || unchanged) return;
          assign(copy.stars);
        }}>{confirm}</button>}
    </div>
  </div>;
}

export function CounterChoices({planner,champions,browse}:{
  planner:Planner;
  champions:ReadonlyMap<number,RunChampion>;
  browse:()=>void;
}) {
  const {readOnly,canEdit,focused,profileId,selections} = planner;
  const [more,setMore] = useState(false);
  const [preview,setPreview] = useState<number | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const id = useId();
  const {first,all,owned,total,hasRoster} = useMemo(() => counterPreview(planner,champions),[planner,champions]);
  if (!focused || (!all.length && !hasRoster)) return null;
  const picked = selections[focused.id]?.counter ?? null;
  const currentName = championLabel(picked ? champions.get(picked.championId) : undefined);
  const visible = more ? all : first;
  const guided = planner.guidance.has(focused.id);
  const usage = all.some(row => row.players);
  const heading = guided || usage || all.some(row => row.featured) ? "Counter picks" : "Your counters";
  const listName = all.every(row => row.recommended) ? "recommended counters" : "counter picks";
  function close() {
    setPreview(null);
    trigger.current?.focus({preventScroll:true});
  }
  return <section className={c.choices} aria-label="Counter choices">
    <header>
      <h3>{heading}</h3>
      {!usage && <PickSources rows={all} guided={guided} compact/>}
      {hasRoster && <button type="button" className={c.browse} disabled={!canEdit} onClick={browse}
        aria-label={`Browse my roster · ${owned} eligible champions`}>
        <Search size={14}/>My roster · {owned}<ChevronRight size={14}/>
      </button>}
    </header>
    {usage && <PickSources rows={all} guided={guided} total={total}/>}
    {hasRoster && !owned && <p className={s.subtle}>No owned copies are eligible. Open My roster to see why.</p>}
    <ul className={c.list}>
      {visible.map(row => {
        const {champion} = row;
        const active = picked?.championId === champion.id;
        const outside = active && row.copies.some(copy => copy.stars === picked.stars && copy.outside);
        const statusId = id+"-"+champion.id;
        const summary = <CounterSummary row={row} total={total} guest={!profileId} readOnly={readOnly}
          inTeam={planner.team.has(champion.id)} picked={active && !outside}/>;
        return <li key={champion.id} data-picked={active} data-expanded={preview === champion.id}>
          {readOnly ? <div className={c.row} data-recommended={row.recommended}>{summary}</div> :
            <button type="button" className={c.row} disabled={!canEdit}
              data-owned={row.copies.some(copy => copy.owned)} data-recommended={row.recommended}
              aria-expanded={preview === champion.id} aria-label={`View ${champion.name} counter options`}
              aria-describedby={statusId}
              onClick={event => {
                trigger.current = event.currentTarget;
                setPreview(preview === champion.id ? null : champion.id);
              }}>
              <span className={c.summary} id={statusId}>{summary}</span>
              {row.reason ? <LockKeyhole size={15}/> : <ChevronDown size={16}/>}
            </button>}
          {!readOnly && preview === champion.id && <CounterOptions
            key={`${picked?.championId}:${picked?.stars}`} planner={planner} candidate={row}
            picked={picked} currentName={currentName} close={close}/>}
        </li>;
      })}
    </ul>
    {all.length > first.length && <button type="button" aria-expanded={more} className={c.more}
      aria-label={more ? "Show fewer "+listName : `Show all ${all.length} ${listName}`}
      onClick={() => {setMore(!more);setPreview(null);}}>
      {more ? "Show fewer" : `Show all ${all.length} picks`}<ChevronDown size={15}/>
    </button>}
  </section>;
}
