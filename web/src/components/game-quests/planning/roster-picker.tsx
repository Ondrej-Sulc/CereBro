"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Search, SlidersHorizontal } from "lucide-react";
import { ChampionGrid } from "./champion-grid";
import { tagName, wheelFightRequirement } from "@/lib/explorer-planning/wheel-rules";
import { hasConditionalRunEffects, matchesRunEffects, type RunEffectIndex } from "@/lib/explorer-quest-runs/effects";
import { evidenceFor, pickerRows, type CounterRow } from "./counter-list";
import { fightAdviceLabels, PickSources } from "./counter-summary";
import { EffectFilters, SelectedFilters } from "./effect-filters";
import type { PickSource, PickKind } from "./pick-candidates";
import { PlanDialog, adviceLabels, guideLabels, restrictionLabels } from "./plan-ui";
import type { Planner } from "./use-run-planner";
import s from "./plan.module.css";
import c from "./counter-choices.module.css";
import f from "./effect-filters.module.css";
import p from "./roster-picker.module.css";

// Each row already contains only the copies that match every current effect.
// Count a champion once per additional choice, including category membership.
function effectCounts(index:RunEffectIndex, rows:CounterRow[], eligibleOnly:boolean) {
  const counts = index.effects.map(() => 0);
  const categories = new Map<number,number[]>();
  index.effects.forEach((effect,id) => {
    if (effect.kind !== "category") return;
    for (const member of effect.members) {
      const ids = categories.get(member) ?? [];
      ids.push(id);
      categories.set(member,ids);
    }
  });
  for (const {champion,copies} of rows) {
    const available = copies.filter(copy => !eligibleOnly || !copy.error).map(copy => ({
      stars:copy.stars, awakened:champion.owned.find(owned => owned.stars === copy.stars)?.isAwakened,
    }));
    const matched = new Set<number>();
    for (const id of index.champions[champion.id] ?? []) {
      if (!available.some(copy => matchesRunEffects(index,champion.id,copy.stars,[id],copy.awakened))) continue;
      matched.add(id);
      for (const category of categories.get(id) ?? []) matched.add(category);
    }
    for (const id of matched) counts[id]++;
  }
  return counts;
}

export function RosterPicker({ planner, kind, close, ownedOnly=false }: {
  planner:Planner; kind:PickKind; close:()=>void; ownedOnly?:boolean;
}) {
  const { champions, focused, guide, advice, team } = planner;
  const [query, setQuery] = useState("");
  const [selectedFilter, setFilter] = useState<PickSource>("all");
  const [rosterOnly,setRosterOnly] = useState(ownedOnly || kind === "synergy");
  const hasRoster = !!planner.profileId && !planner.readOnly && champions.some(c => c.owned.length);
  const inRoster = hasRoster && rosterOnly;
  const [classFilter, setClassFilter] = useState("");
  const [effects,setEffects] = useState<RunEffectIndex | null>(null);
  const [selected,setSelected] = useState<number[]>([]);
  const [expanded,setExpanded] = useState(false);
  const filtersId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const rosterSwitch = useRef<HTMLButtonElement>(null);
  const scopes = useRef<HTMLDivElement>(null);
  const returning = useRef(false);
  const [more, setMore] = useState(24);
  const body = useRef<HTMLDivElement>(null);
  const focusIndex = useRef<number | null>(null);
  const [preview,setPreview] = useState<number | null>(null);
  const fight = kind === "synergy" ? null : focused;
  const classes = useMemo(() => [...new Set(champions.map(champion => champion.class))].sort(), [champions]);
  const tags = useMemo(() => new Map(champions.map(c => [c.id,c.tags.map(tagName)])),[champions]);
  const evidence = useMemo(() => evidenceFor(planner,kind),[planner,kind]);
  const filters: [PickSource,string][] = [["all","All"]];
  if (team.size) filters.push(["team","Team"]);
  if (champions.some(c => evidence.byChampion.get(c.id)?.recommended)) filters.push(["suggested","Recommended"]);
  if (champions.some(c => evidence.byChampion.get(c.id)?.featured)) filters.push(["featured","Featured"]);
  if (champions.some(c => evidence.byChampion.get(c.id)?.players)) filters.push(["popular","Popular"]);
  const [filter,scope] = filters.find(([id]) => id === selectedFilter) ?? filters[0];
  const candidates = useMemo(() => {
    if (!effects || !selected.length) return pickerRows(planner,kind,filter,evidence,inRoster);
    return pickerRows(planner,kind,filter,evidence,inRoster,(id,stars,awakened) => matchesRunEffects(effects,id,stars,selected,awakened))
      .map(row => ({...row,conditional:row.copies.every(copy =>
        (row.hasEligible && copy.error) || hasConditionalRunEffects(effects,row.champion.id,selected,copy.stars))}));
  },[planner,kind,filter,evidence,inRoster,effects,selected]);
  const tagOnly = query.trimStart().startsWith("#");
  const term = tagName(query);
  // Decide exactness before filtering by roster, class or eligibility.
  // Otherwise #Avengers could silently include Mighty Avengers on a smaller tab.
  const exactTag = tagOnly && [...tags.values()].some(names => names.includes(term));
  const wheel = wheelFightRequirement(guide,fight?.id);
  const [eligibleOnly,setEligibleOnly] = useState(() =>
    kind === "counter" && !!wheel && candidates.some(row => row.hasEligible));
  const activeCount = selected.length + Number(eligibleOnly) + Number(!!classFilter);
  const pool = useMemo(() => candidates.filter(({ champion }) => {
    if (classFilter && champion.class !== classFilter) return false;
    if (!tagOnly && (!term || tagName(champion.name).includes(term))) return true;
    return tags.get(champion.id)?.some(tag => exactTag ? tag === term : tag.includes(term));
  }),[candidates,classFilter,exactTag,tagOnly,tags,term]);
  const eligible = useMemo(() => pool.filter(row => row.hasEligible),[pool]);
  const matches = eligibleOnly ? eligible : pool;
  const lockedCount = pool.length - eligible.length;
  const counts = useMemo(() => expanded && effects ? effectCounts(effects,matches,eligibleOnly) : [],
    [expanded,effects,matches,eligibleOnly]);
  const title = kind === "synergy" ? "Add a synergy champion" :
    `${kind === "counter" ? "Counter" : "Pre-fight"} for ${fight?.name ?? "this fight"}`;
  const filterTitle = fight ? `Filters · ${fight.name}` : "Champion filters";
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

  // The browsing controls unmount while editing filters. Reveal the active
  // scope on narrow phones, without moving the surrounding page or dialog.
  useLayoutEffect(() => {
    if (expanded) return;
    if (returning.current) {
      trigger.current?.focus({preventScroll:true});
      returning.current = false;
    }
    const row = scopes.current;
    const tab = row?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!row || !tab) return;
    const right = tab.offsetLeft + tab.offsetWidth;
    if (tab.offsetLeft < row.scrollLeft) row.scrollLeft = tab.offsetLeft;
    else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth;
  },[expanded,filter]);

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
  }
  function toggleRoster() {
    setRosterOnly(current => !current);
    reset();
  }
  function changeClass(value:string) {
    setClassFilter(value);
    reset();
    if (!expanded) trigger.current?.focus({preventScroll:true});
  }
  function clearQuery() {
    setQuery("");
    reset();
  }
  function clear() {
    setClassFilter("");
    setSelected([]);
    setEligibleOnly(false);
    reset();
    if (!expanded) trigger.current?.focus({preventScroll:true});
  }
  function show() {
    returning.current = true;
    setExpanded(false);
  }

  return <PlanDialog title={expanded ? filterTitle : title} close={close} picker back={expanded ? show : undefined}>
    {expanded ? <EffectFilters id={filtersId} index={effects} loaded={setEffects} selected={selected} toggle={toggle}
      classes={classes} classFilter={classFilter} setClassFilter={changeClass} counts={counts}
      scope={inRoster ? (filter === "all" ? "My roster" : scope+" · My roster") : scope}
      queryText={query} clearQuery={clearQuery}
      count={matches.length} eligibleCount={eligible.length} eligibleOnly={eligibleOnly}
      toggleEligible={toggleEligible} clear={clear} show={show}/> : <>
      <div className={`${s.pickerControls} ${p.controls}`}>
        <div className={s.searchRow}>
          <label className={s.search}><Search size={16} aria-hidden="true"/>
            <input type="search" aria-label="Find a champion" value={query} placeholder="Name or tag"
              onChange={event => { setQuery(event.target.value); reset(); }}/>
          </label>
          <button ref={trigger} type="button" aria-label="Filters" aria-expanded={expanded}
            aria-describedby={activeCount ? filtersId+"-count" : undefined} title="Filter by class, eligibility, category, ability, immunity or resistance"
            className={`${s.secondary} ${f.trigger}`} onClick={() => {reset(); setExpanded(true);}}>
            <SlidersHorizontal size={16} aria-hidden="true"/>Filters
            {activeCount > 0 && <span id={filtersId+"-count"}>{activeCount}<span className="sr-only"> active</span></span>}
          </button>
        </div>
        {filters.length > 1 && <div ref={scopes} className={p.scopes} role="group" aria-label="Champion filters">
          {filters.map(([id,label]) => <button key={id} type="button" aria-pressed={filter === id}
            onClick={() => {setFilter(id); reset();}}>{label}</button>)}
        </div>}
      </div>
      <div ref={body} className={`${s.dialogBody} ${p.results}`} key={JSON.stringify([filter,tagOnly,term,classFilter,selected])}>
        {(selected.length > 0 || classFilter) && <div className={f.active}>
          <SelectedFilters index={effects} selected={selected} toggle={toggle} classFilter={classFilter} removeClass={() => changeClass("")}/>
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
        <div className={p.availability}>
          <span aria-live="polite"><strong>{eligible.length} eligible</strong>
            {lockedCount > 0 && <span> {lockedCount} locked</span>}
          </span>
          <div>
            {(lockedCount > 0 || eligibleOnly) && <button type="button" role="switch" aria-checked={eligibleOnly}
              aria-label="Eligible only" onClick={toggleEligible}>
              Eligible only<span aria-hidden="true"/>
            </button>}
            {hasRoster && <button ref={rosterSwitch} type="button" role="switch" aria-checked={inRoster}
              aria-label="My roster" onClick={toggleRoster}>
              My roster<span aria-hidden="true"/>
            </button>}
          </div>
        </div>
        {!matches.length && <div className={p.empty}>
          <p role="status">{lockedCount ? "All matches are locked for this fight." :
            inRoster ? "No matches in your roster." : "No champions match these filters."}</p>
          {lockedCount > 0 ? <button type="button" onClick={toggleEligible}>Show locked champions</button> :
            inRoster ? <button type="button" onClick={() => {
              toggleRoster();
              rosterSwitch.current?.focus({preventScroll:true});
            }}>Include unowned</button> :
            query ? <button type="button" onClick={clearQuery}>Clear search</button> :
            filter !== "all" && <button type="button" onClick={() => {setFilter("all"); reset();}}>Browse all champions</button>}
        </div>}
        <ChampionGrid label="Available champions" rows={matches.slice(0,more)} planner={planner}
          kind={kind} preview={preview} setPreview={setPreview} total={evidence.total} onPicked={close} ownedOnly={inRoster}/>
        {matches.length > more && <button type="button" className={s.secondary} onClick={event => {
          focusIndex.current = event.detail === 0 ? more : null;
          setMore(n => n+36);
        }}>More champions · {matches.length - more} left</button>}
      </div>
    </>}
  </PlanDialog>;
}
