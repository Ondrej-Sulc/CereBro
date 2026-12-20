"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Search, SlidersHorizontal } from "lucide-react";
import { ChampionGrid } from "./champion-grid";
import { tagName, wheelFightRequirement } from "@/lib/explorer-planning/wheel-rules";
import { hasConditionalRunEffects, matchesRunEffects, type RunEffectIndex } from "@/lib/explorer-quest-runs/effects";
import { evidenceFor, pickerRows } from "./counter-list";
import { fightAdviceLabels, PickSources } from "./counter-summary";
import { EffectFilters, SelectedFilters } from "./effect-filters";
import type { Filter, PickKind } from "./pick-candidates";
import { PlanDialog, adviceLabels, guideLabels, restrictionLabels } from "./plan-ui";
import type { Planner } from "./use-run-planner";
import s from "./plan.module.css";
import c from "./counter-choices.module.css";
import f from "./effect-filters.module.css";

export function RosterPicker({ planner, kind, close, ownedOnly=false }: {
  planner:Planner; kind:PickKind; close:()=>void; ownedOnly?:boolean;
}) {
  const { champions, focused, guide, advice, team } = planner;
  const [query, setQuery] = useState("");
  const [selectedFilter, setFilter] = useState<Filter>(ownedOnly || kind === "synergy" ? "owned" : "all");
  const [classFilter, setClassFilter] = useState("");
  const [effects,setEffects] = useState<RunEffectIndex | null>(null);
  const [selected,setSelected] = useState<number[]>([]);
  const [eligibleOnly,setEligibleOnly] = useState(false);
  const activeCount = selected.length + Number(eligibleOnly);
  const [expanded,setExpanded] = useState(false);
  const filtersId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [more, setMore] = useState(24);
  const body = useRef<HTMLDivElement>(null);
  const focusIndex = useRef<number | null>(null);
  const [preview,setPreview] = useState<number | null>(null);
  const fight = kind === "synergy" ? null : focused;
  const classes = useMemo(() => [...new Set(champions.map(champion => champion.class))].sort(), [champions]);
  const tags = useMemo(() => new Map(champions.map(c => [c.id,c.tags.map(tagName)])),[champions]);
  const evidence = useMemo(() => evidenceFor(planner,kind),[planner,kind]);
  const filters: [Filter,string][] = [["all","All"]];
  if (champions.some(champion => champion.owned.length)) filters.push(["owned","My roster"]);
  if (team.size) filters.push(["team","Team"]);
  if (champions.some(c => evidence.byChampion.get(c.id)?.recommended)) filters.push(["suggested","Recommended"]);
  if (champions.some(c => evidence.byChampion.get(c.id)?.featured)) filters.push(["featured","Featured"]);
  if (champions.some(c => evidence.byChampion.get(c.id)?.players)) filters.push(["popular","Popular"]);
  const filter = filters.some(([id]) => id === selectedFilter) ? selectedFilter : "all";
  const candidates = useMemo(() => {
    if (!effects || !selected.length) return pickerRows(planner,kind,filter,evidence);
    return pickerRows(planner,kind,filter,evidence,(id,stars,awakened) => matchesRunEffects(effects,id,stars,selected,awakened))
      .map(row => ({...row,conditional:row.copies.every(copy =>
        (row.hasEligible && copy.error) || hasConditionalRunEffects(effects,row.champion.id,selected,copy.stars))}));
  },[planner,kind,filter,evidence,effects,selected]);
  const tagOnly = query.trimStart().startsWith("#");
  const term = tagName(query);
  // Decide exactness before filtering by roster, class or eligibility.
  // Otherwise #Avengers could silently include Mighty Avengers on a smaller tab.
  const exactTag = tagOnly && [...tags.values()].some(names => names.includes(term));
  const matches = candidates.filter(({ champion,hasEligible }) => {
    if (eligibleOnly && !hasEligible) return false;
    if (classFilter && champion.class !== classFilter) return false;
    if (!tagOnly && (!term || tagName(champion.name).includes(term))) return true;
    return tags.get(champion.id)?.some(tag => exactTag ? tag === term : tag.includes(term));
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

  // Keyboard activation must enter the newly revealed page, even when
  // its last button disappears. A touch scroll keeps its current position.
  useLayoutEffect(() => {
    if (focusIndex.current == null) return;
    const first = body.current?.querySelectorAll<HTMLButtonElement>("li[data-eligible] > button")[focusIndex.current];
    focusIndex.current = null;
    first?.focus({preventScroll:true});
    first?.scrollIntoView?.({block:"nearest"});
  },[more]);

  function reset() {
    setMore(24);
    setPreview(null);
  }

  function toggle(id:number) {
    setSelected(current => current.includes(id) ? current.filter(effect => effect !== id) : [...current,id]);
    reset();
    if (!expanded) trigger.current?.focus({preventScroll:true});
  }
  function toggleEligible() {
    setEligibleOnly(current => !current);
    reset();
    if (!expanded) trigger.current?.focus({preventScroll:true});
  }
  function clear() {
    setQuery("");
    setClassFilter("");
    setSelected([]);
    setEligibleOnly(false);
    reset();
    if (!expanded) trigger.current?.focus({preventScroll:true});
  }
  function show() {
    setExpanded(false);
    trigger.current?.focus({preventScroll:true});
  }

  return <PlanDialog title={title} close={close} picker back={expanded ? show : undefined}>
    <div className={s.pickerControls}>
      <div className={s.searchRow}>
        <label className={s.search}><Search size={16} aria-hidden="true"/>
          <input type="search" aria-label="Find a champion" value={query} placeholder="Name or tag"
            onChange={event => { setQuery(event.target.value); reset(); }}/>
        </label>
        <select aria-label="Champion class" value={classFilter} onChange={event => { setClassFilter(event.target.value); reset(); }}>
          <option value="">All classes</option>
          {classes.map(c => <option key={c} value={c}>{c[0]+c.slice(1).toLowerCase()}</option>)}
        </select>
        <button ref={trigger} type="button" aria-label="Filters" aria-expanded={expanded}
          aria-describedby={activeCount ? filtersId+"-count" : undefined} title="Filter by eligibility, category, ability, immunity or resistance"
          aria-controls={expanded ? filtersId : undefined} className={`${s.secondary} ${f.trigger}`}
          onClick={() => {if (expanded) show(); else {reset(); setExpanded(true);}}}>
          <SlidersHorizontal size={16} aria-hidden="true"/>Filters
          {activeCount > 0 && <span id={filtersId+"-count"}>{activeCount}<span className="sr-only"> active</span></span>}
        </button>
      </div>
      {filters.length > 1 && <div className={`${s.filters} ${c.filters}`} data-count={filters.length} role="group" aria-label="Champion filters">
        {filters.map(([id,label]) => <button key={id} type="button" aria-pressed={filter === id}
          onClick={() => {setFilter(id); reset();}}>{label}</button>)}
      </div>}
    </div>
    {expanded ? <EffectFilters id={filtersId} index={effects} loaded={setEffects} selected={selected} toggle={toggle}
      count={matches.length} eligibleOnly={eligibleOnly} toggleEligible={toggleEligible} clear={clear} show={show}/> :
    <div ref={body} className={s.dialogBody} key={JSON.stringify([filter,tagOnly,term,classFilter,selected,eligibleOnly])}>
      {(activeCount > 0 || (!matches.length && (query || classFilter))) && <div className={f.active}>
        <SelectedFilters index={effects} selected={selected} toggle={toggle} removeEligible={eligibleOnly ? toggleEligible : undefined}/>
        <button type="button" onClick={clear}>Clear filters</button>
      </div>}
      <div className={c.rules}>
        {wheel && <p className={s.rules}>{wheel}</p>}
        {kind === "prefight" && planner.solo && <p className={s.rules}>Use the same champion and star level as the counter.</p>}
        {restrictions.length > 0 && <p className={s.rules}>Required · {restrictions.join(" · ")}</p>}
        {guide.championRequirement && !guide.championRequirement.resolved &&
          <p className={s.subtle}>Unverified rule · {guide.championRequirement.label}</p>}
        {guideHints.length > 0 && <p className={s.subtle}>For this guide · {guideHints.join(" · ")}</p>}
        <PickSources rows={matches} total={evidence.total} classicSnapshotAt={evidence.classicSnapshotAt}
          guided={kind === "counter" && !!fight && planner.guidance.has(fight.id)}/>
      </div>
      {!matches.length && <p role="status" className={s.empty}>No champions match these filters.</p>}
      <ChampionGrid label="Available champions" rows={matches.slice(0,more)} planner={planner}
        kind={kind} preview={preview} setPreview={setPreview} total={evidence.total} onPicked={close} ownedOnly={filter === "owned"}/>
      {matches.length > more && <button type="button" className={s.secondary} onClick={event => {
        focusIndex.current = event.detail === 0 ? more : null;
        setMore(n => n+36);
      }}>More champions · {matches.length - more} left</button>}
    </div>}
  </PlanDialog>;
}
