"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown, LockKeyhole, Search } from "lucide-react";
import type { RunPick } from "@/lib/explorer-quest-runs/types";
import { wheelFightRequirement } from "@/lib/explorer-planning/wheel-rules";
import { evidenceFor, pickerRows } from "./counter-list";
import { CounterSummary, fightAdviceLabels, PickSources } from "./counter-summary";
import type { Filter, PickCandidate, PickKind } from "./pick-candidates";
import { PlanDialog, adviceLabels, guideLabels, restrictionLabels } from "./plan-ui";
import type { Planner } from "./use-run-planner";
import s from "./plan.module.css";
import c from "./counter-choices.module.css";

export function RarityOptions({ label, copies, selectedStars, onChoose, onBlocked, outside = false }: {
  label:string; copies:PickCandidate["copies"]; selectedStars?:number | null;
  outside?:boolean;
  onChoose:(stars:number)=>void; onBlocked:(message:string)=>void;
}) {
  const [expanded,setExpanded] = useState(false);
  const locked = copies.filter(copy => !copy.owned && copy.error);
  const visible = copies.filter(copy => copy.owned || !copy.error);
  const toggle = `${expanded ? "Hide" : "Show"} ${locked.length} locked ${locked.length === 1 ? "rarity" : "rarities"} for ${label}`;
  function option(copy:PickCandidate["copies"][number]) {
    const description = `${label}, ${copy.stars} stars, ${copy.owned ? "owned rank " + copy.rank : "hypothetical"}`
      + (copy.outside ? ", outside guide" : "");
    const selected = selectedStars === copy.stars;
    return <button key={copy.stars} type="button" data-owned={copy.owned}
      aria-disabled={Boolean(copy.error)} aria-pressed={selected}
      aria-label={copy.error ? `${description}, ${copy.error}` : description}
      title={copy.error ?? description}
      onClick={() => {
        if (copy.error) { onBlocked(`${label} · ${copy.stars}★ — ${copy.error}`); return; }
        onChoose(copy.stars);
      }}>
      {copy.error ? <LockKeyhole size={11}/> : selected ? <Check size={12}/> : null}
      {copy.stars}★<small>{copy.owned ? `R${copy.rank}` : "Manual"}</small>
      {!outside && copy.outside && <small className={s.outside}>Outside guide</small>}
    </button>;
  }
  return <div className={`${s.copies} ${c.rarities}`} role="group" aria-label={`Rarity for ${label}`}>
    {visible.map(option)}
    {locked.length > 0 && <button type="button" className={c.lockedToggle} aria-expanded={expanded}
      aria-label={toggle} onClick={() => setExpanded(!expanded)}>
      {locked.length} locked<ChevronDown size={14}/>
    </button>}
    {expanded && locked.map(option)}
  </div>;
}

export function BlockedCopies({row}:{row:PickCandidate}) {
  const {champion,copies,reason} = row;
  return <div>
    <p className={s.rules}>{reason}</p>
    {copies.length > 0 && <details className={c.blockedCopies}>
      <summary aria-label={`Inspect locked copies of ${champion.name}`}>Inspect copies · {copies.length}<ChevronDown size={14}/></summary>
      {copies.map(copy => <p key={copy.stars}>
        {copy.stars}★ {copy.owned ? `Owned · R${copy.rank}` : "Manual"}{copy.error && copy.error !== reason && " · "+copy.error}
      </p>)}
    </details>}
  </div>;
}

export function RosterPicker({ planner, kind, close, ownedOnly=false }: {
  planner:Planner; kind:PickKind; close:()=>void; ownedOnly?:boolean;
}) {
  const { champions, draft, focused, guide, advice, team, pick } = planner;
  const [query, setQuery] = useState("");
  const [selectedFilter, setFilter] = useState<Filter>(ownedOnly ? "owned" : "all");
  const [classFilter, setClassFilter] = useState("");
  const [more, setMore] = useState(24);
  const [why, setWhy] = useState<{id:number; message:string} | null>(null);
  const [replacement,setReplacement] = useState<RunPick | null>(null);
  const fight = kind === "synergy" ? null : focused;
  const picked = fight && kind !== "synergy" ? draft.selections[fight.id]?.[kind] : null;
  const classes = useMemo(() => [...new Set(champions.map(champion => champion.class))].sort(), [champions]);
  const evidence = useMemo(() => evidenceFor(planner,kind),[planner,kind]);
  const filters: [Filter,string][] = [["all","All"]];
  if (champions.some(champion => champion.owned.length)) filters.push(["owned","My roster"]);
  if (team.size) filters.push(["team","Team"]);
  if (champions.some(c => evidence.byChampion.get(c.id)?.recommended)) filters.push(["suggested","Suggested"]);
  if (champions.some(c => evidence.byChampion.get(c.id)?.featured)) filters.push(["featured","Featured"]);
  const filter = filters.some(([id]) => id === selectedFilter) ? selectedFilter : "all";
  const candidates = useMemo(() => pickerRows(planner,kind,filter,evidence),[planner,kind,filter,evidence]);
  const term = query.trim().replace(/^#/,"").toLowerCase();
  const matches = candidates.filter(({ champion }) => {
    if (classFilter && champion.class !== classFilter) return false;
    return !term || [champion.name, ...champion.tags].some(name => name.toLowerCase().includes(term));
  });
  const title = kind === "synergy" ? "Add a synergy champion" :
    `${kind === "counter" ? "Counter" : "Pre-fight"} for ${fight?.name ?? "this fight"}`;
  const wheel = wheelFightRequirement(guide,fight?.id);
  const restrictions = [...new Set([
    ...guideLabels(guide), !wheel && guide.championRequirement?.resolved && guide.championRequirement.label,
    ...(fight ? restrictionLabels(guide.encounters[fight.id]?.restrictions) : []),
  ].filter(Boolean))];
  const nativeSeven = guide.championRequirement?.resolved && guide.championRequirement.groups.every(group => group.includes("t7"));
  const guideHints = kind === "counter" && advice && fight ? [
    ...adviceLabels(advice.restrictions),...fightAdviceLabels(planner,fight.id),
  ].filter(label => !nativeSeven || label !== "7★") : [];

  function reset() {
    setMore(24);
    setWhy(null);
    setReplacement(null);
  }

  function choose(championId:number,stars:number) {
    const prefight = fight && draft.selections[fight.id]?.prefight;
    const clearsPrefight = kind === "counter" && planner.pairedPrefight && prefight &&
      (prefight.championId !== championId || prefight.stars !== stars);
    if (clearsPrefight) {
      setReplacement({championId,stars});
      setWhy(null);
      return;
    }
    pick(kind,{championId,stars});
    close();
  }

  return <PlanDialog title={title} close={close}>
    <div className={s.pickerControls}>
      <div className={s.searchRow}>
        <label className={s.search}><Search size={16} aria-hidden="true"/>
          <input type="search" aria-label="Find a champion" value={query} placeholder="Champion or tag"
            onChange={event => { setQuery(event.target.value); reset(); }}/>
        </label>
        <select aria-label="Champion class" value={classFilter} onChange={event => { setClassFilter(event.target.value); reset(); }}>
          <option value="">All classes</option>
          {classes.map(c => <option key={c} value={c}>{c[0]+c.slice(1).toLowerCase()}</option>)}
        </select>
      </div>
      {filters.length > 1 && <div className={s.filters} role="group" aria-label="Champion filters">
        {filters.map(([id,label]) => <button key={id} type="button" aria-pressed={filter === id}
          onClick={() => {setFilter(id); reset();}}>{label}</button>)}
      </div>}
    </div>
    <div className={s.dialogBody} key={JSON.stringify([filter,term,classFilter])}>
      <div className={c.rules}>
        {wheel && <p className={s.rules}>{wheel}</p>}
        {kind === "prefight" && planner.solo && <p className={s.rules}>Use the same champion and star level as the counter.</p>}
        {restrictions.length > 0 && <p className={s.rules}>Required · {restrictions.join(" · ")}</p>}
        {guide.championRequirement && !guide.championRequirement.resolved &&
          <p className={s.subtle}>Unverified rule · {guide.championRequirement.label}</p>}
        {guideHints.length > 0 && <p className={s.subtle}>For this guide · {guideHints.join(" · ")}</p>}
        {filter !== "owned" && <p className={s.subtle}>Tap a rarity to select it. Manual copies are hypothetical.</p>}
        <PickSources rows={matches} total={evidence.total}
          guided={kind === "counter" && !!fight && planner.guidance.has(fight.id)}/>
      </div>
      {!matches.length && <p className={s.empty}>No champions match these filters.</p>}
      <ul className={c.catalog} aria-label="Available champions">
        {matches.slice(0,more).map(row => {
          const {champion,copies,reason,outside} = row;
          const active = picked?.championId === champion.id;
          const pending = replacement?.championId === champion.id &&
            copies.some(copy => copy.stars === replacement.stars && !copy.error);
          return <li key={champion.id} data-eligible={!reason} data-picked={active}>
            <div className={c.row}>
              <CounterSummary row={row} total={evidence.total} guest={!planner.profileId} inTeam={team.has(champion.id)}
                picked={active} catalog/>
            </div>
            {reason ? <BlockedCopies row={row}/> :
              <RarityOptions label={champion.name} outside={outside} copies={copies}
                selectedStars={pending ? replacement.stars : active ? picked?.stars : null}
                onBlocked={message => {setReplacement(null);setWhy({id:champion.id,message});}}
                onChoose={stars => choose(champion.id,stars)}/>}
            {why?.id === champion.id && <p className={s.warning} role="status">{why.message}</p>}
            {pending && <div className={c.confirm}>
              <p role="status" className={s.warning}>Replacing this counter also clears its pre-fight.</p>
              <div className={s.confirmCounter}>
                <button type="button" className={s.secondary} onClick={() => setReplacement(null)}>Cancel</button>
                <button type="button" className={s.primary} onClick={() => {pick(kind,replacement);close();}}>Replace counter</button>
              </div>
            </div>}
          </li>;
        })}
      </ul>
      {matches.length > more && <button type="button" className={s.secondary} onClick={() => setMore(n => n + 36)}>More champions · {matches.length - more} left</button>}
    </div>
  </PlanDialog>;
}
