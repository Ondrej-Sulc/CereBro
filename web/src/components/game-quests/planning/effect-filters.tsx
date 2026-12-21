"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { CLASS_ICONS } from "@/app/profile/roster/constants";
import { Check, ChevronDown, Info, Layers, ListChecks, Search, ShieldCheck, ShieldHalf, Sparkles, X } from "lucide-react";
import { EffectGlyph } from "@/components/effect-glyph";
import { loadRunEffects, type RunEffect, type RunEffectIndex } from "@/lib/explorer-quest-runs/effects";
import s from "./plan.module.css";
import f from "./effect-filters.module.css";

const groups = [
  {kind:"category",label:"Categories",aliases:"", Icon:Layers},
  {kind:"immunity",label:"Immunities",aliases:"immune", Icon:ShieldCheck},
  {kind:"ability",label:"Abilities",aliases:"", Icon:Sparkles},
  {kind:"resistance",label:"Resistances",aliases:"resistant", Icon:ShieldHalf},
] as const;

function className(value:string) {
  return value[0]+value.slice(1).toLowerCase();
}

function effectName({name,direction}:RunEffect) {
  switch (direction) {
    case "inflict": return "Inflicts "+name;
    case "gain": return "Gains "+name;
    case "unknown": return name+" · direction unknown";
    default: return name;
  }
}

function labelFor(effect:RunEffect) {
  const {kind} = effect;
  return `${kind[0].toUpperCase()+kind.slice(1)} · ${effectName(effect)}`;
}

function useEffectCategories(index:RunEffectIndex | null) {
  return useMemo(() => {
    const categories:Record<number,string[]> = {};
    for (const effect of index?.effects ?? []) {
      if (effect.kind !== "category") continue;
      for (const id of effect.members) (categories[id] ??= []).push(effect.name);
    }
    return categories;
  },[index]);
}

type Selection = {
  index:RunEffectIndex | null;
  selected:number[];
  toggle:(id:number)=>void;
};

export function SelectedFilters({index,selected,toggle,classFilter,removeClass,strip=false}:Selection & {
  classFilter?:string; removeClass?:()=>void; strip?:boolean;
}) {
  const chips = useRef<HTMLDivElement>(null);
  const categories = useEffectCategories(index);
  const removed = useRef<number | null>(null);
  const lastCount = useRef(selected.length);
  useLayoutEffect(() => {
    const row = chips.current;
    if (!strip || !row) return;
    const buttons = row.querySelectorAll("button");
    // Reveal the latest choice horizontally. scrollIntoView would also move
    // the whole checklist when the strip is above the visible area.
    if (removed.current !== null) {
      const next = buttons[removed.current] ?? buttons[buttons.length-1];
      (next ?? row).focus({preventScroll:true});
      if (!next || next.offsetWidth > row.clientWidth) row.scrollLeft = next?.offsetLeft ?? 0;
      removed.current = null;
    } else if (selected.length > lastCount.current) {
      row.scrollLeft = buttons[buttons.length-1].offsetLeft;
    }
    lastCount.current = selected.length;
  },[selected,strip]);

  function reveal(button:HTMLButtonElement) {
    const row = chips.current;
    if (!strip || !row || !button.matches(":focus-visible") || button.offsetWidth > row.clientWidth) return;
    const left = button.offsetLeft;
    const right = left + button.offsetWidth;
    if (left < row.scrollLeft) row.scrollLeft = left;
    else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth;
  }

  if (!strip && !classFilter && !selected.length) return null;
  return <div ref={chips} className={f.chips} role="group" aria-label="Selected filters"
    data-strip={strip} tabIndex={strip ? -1 : undefined}>
    {strip && !selected.length && <span><ListChecks size={16} aria-hidden="true"/>Match all effects on one copy</span>}
    {classFilter && removeClass && <button type="button" aria-label={"Remove "+className(classFilter)} onClick={removeClass}>
      {className(classFilter)}<X size={14} aria-hidden="true"/>
    </button>}
    {index && selected.map((id,position) => {
      const effect = index.effects[id];
      const label = labelFor(effect);
      return <button key={id} type="button" aria-label={"Remove "+label} onFocus={event => reveal(event.currentTarget)} onClick={() => {
        if (strip) removed.current = position;
        toggle(id);
      }}>
        <EffectGlyph variant="badge" {...effect} categories={categories[id]} size={effect.kind === "category" ? 16 : 21}/>{label}<X size={14} aria-hidden="true"/>
      </button>;
    })}
  </div>;
}

function EffectGroup({group,ids,index,selected,toggle,counts,categories,searching}:Selection & {
  group:typeof groups[number]; ids:number[]; index:RunEffectIndex; counts:number[];
  categories:Record<number,string[]>; searching:boolean;
}) {
  // Keep the tap targets still while users combine effects. Re-rank only
  // on opening the section or starting a new search.
  function matchingFirst() {
    return [...ids.filter(id => counts[id] > 0), ...ids.filter(id => !counts[id])];
  }
  const [order,setOrder] = useState(() => searching ? matchingFirst() : null);
  const [limit,setLimit] = useState(searching ? 12 : 32);
  const {kind,label,Icon} = group;
  const prefix = useId();
  const chosen = selected.filter(id => index.effects[id].kind === kind);
  const examples = chosen.length ? chosen : ids.filter(id => counts[id] > 0);
  const hint = [...new Set((examples.length ? examples : ids).map(id => index.effects[id].name))].slice(0,3).join(", ");
  return <section className={f.group} data-kind={kind}>
    <h3>
      <button type="button" aria-expanded={!!order} aria-label={label} onClick={() => setOrder(order ? null : matchingFirst())}>
        <Icon size={20} aria-hidden="true"/>
        <span>{label}{!order && <small>{hint}</small>}</span>
        {chosen.length > 0 && <strong>{chosen.length} selected</strong>}
        <ChevronDown size={17} aria-hidden="true"/>
      </button>
    </h3>
    {order && <div className={f.checks} role="group" aria-label={label+" options"}>
      {order.slice(0,limit).map(id => {
        const effect = index.effects[id];
        const checked = selected.includes(id);
        const count = counts[id];
        return <label key={id} data-zero={count === 0}>
          <input type="checkbox" checked={checked} aria-label={labelFor(effect)} onChange={() => toggle(id)}
            aria-describedby={prefix+id}/>
          <span id={prefix+id} className="sr-only">{count} matching {count === 1 ? "champion" : "champions"}</span>
          <EffectGlyph variant="badge" {...effect} categories={categories[id]} size={kind === "category" ? 16 : 22}/>
          <span>{effectName(effect)}</span>
          {checked ? <Check size={16} aria-hidden="true"/> : <small aria-hidden="true">{count}</small>}
        </label>;
      })}
      {ids.length > limit && <button type="button" className={s.secondary}
        onClick={() => setLimit(limit+32)}>More {label.toLowerCase()} · {ids.length-limit} left</button>}
    </div>}
  </section>;
}

export function EffectFilters({id,index,selected,toggle,loaded,clear,show,count,eligibleOnly,toggleEligible,
  counts,eligibleCount,classes,classFilter,setClassFilter,scope,queryText,clearQuery}:Selection & {
  id:string; loaded:(index:RunEffectIndex)=>void; clear:()=>void; show:()=>void; count:number;
  eligibleOnly:boolean; toggleEligible:()=>void;
  counts:number[]; eligibleCount:number; classes:string[]; classFilter:string; setClassFilter:(value:string)=>void;
  scope:string; queryText:string; clearQuery:()=>void;
}) {
  const [query,setQuery] = useState("");
  const [failed,setFailed] = useState(false);
  const [attempt,setAttempt] = useState(0);
  const panel = useRef<HTMLElement>(null);
  const categories = useEffectCategories(index);
  const list = useRef<HTMLDivElement>(null);
  // Keep the keyboard closed on touch devices until the user chooses to search.
  useLayoutEffect(() => { panel.current?.focus({preventScroll:true}); },[attempt]);
  useEffect(() => {
    if (index) return;
    let active = true;
    loadRunEffects().then(data => { if (active) loaded(data); },() => { if (active) setFailed(true); });
    return () => { active = false; };
  },[index,loaded,attempt]);

  const search = query.trim().toLowerCase();
  const visible = useMemo(() => {
    const words = search.split(/\s+/);
    return groups.map(group => ({
      group,
      ids:index?.effects.flatMap((effect,id) => {
        if (effect.kind !== group.kind) return [];
        const terms = [effectName(effect),effect.kind,group.label,group.aliases].join(" ").toLowerCase();
        return words.every(word => terms.includes(word)) ? [id] : [];
      }) ?? [],
    })).filter(group => group.ids.length);
  },[search,index]);

  function toTop() {
    if (list.current) list.current.scrollTop = 0;
  }
  return <section id={id} ref={panel} tabIndex={-1} aria-label="Filter by effects" className={f.panel}>
    <div ref={list} className={f.scroller}>
      <div className={f.scope}>
        <span>{scope === "All" && !classFilter ? "All champions" : scope}
          {classFilter && <strong> · {className(classFilter)}</strong>}
        </span>
        <label className={f.eligible}>
          Eligible only<input type="checkbox" checked={eligibleOnly} aria-label="Eligible only" onChange={toggleEligible}/>
        </label>
      </div>
      {queryText.trim() && <button type="button" className={f.query} onClick={clearQuery} aria-label={"Clear champion search "+queryText}>
        <Search size={14} aria-hidden="true"/><span>{queryText}</span><X size={14} aria-hidden="true"/>
      </button>}
      <div className={f.classes} role="group" aria-label="Champion class">
        <button type="button" aria-pressed={!classFilter} aria-label="All classes" onClick={() => setClassFilter("")}>All</button>
        {classes.map(value => <button key={value} type="button" title={className(value)}
          aria-pressed={classFilter === value} onClick={() => setClassFilter(value === classFilter ? "" : value)}>
          <Image src={CLASS_ICONS[value as keyof typeof CLASS_ICONS]} width={22} height={22} unoptimized alt={className(value)}/>
        </button>)}
      </div>
      <div className={f.tools}>
        <label className={s.search}><Search size={16} aria-hidden="true"/>
          <input type="search" aria-label="Find an effect" value={query} placeholder="Search effects and categories"
            onChange={event => {setQuery(event.target.value); toTop();}}/>
        </label>
        <SelectedFilters strip index={index} selected={selected} toggle={toggle}/>
      </div>
      <div className={f.options}>
        {failed ? <div role="alert">
          Couldn’t load effects. You can still browse champions.
          <button type="button" className={s.secondary} onClick={() => {
            setFailed(false);
            setAttempt(attempt+1);
          }}>Retry</button>
        </div> : !index ? <p role="status">Loading effects…</p> :
          !index.effects.length ? <p role="status">No effects are listed yet.</p> :
          !visible.length ? <p role="status">No effects match. Try a different name.</p> :
          visible.map(({group,ids}) => <EffectGroup key={group.kind+":"+search} group={group} ids={ids} index={index}
            selected={selected} toggle={toggle} categories={categories} counts={counts} searching={!!search}/>)}
        <details className={f.help}>
          <summary><Info size={15} aria-hidden="true"/>How filters work</summary>
          <p>Counts show how many champions would match. One copy must have every selected effect and at least one ability in each selected category.</p>
          <p>Signature-only effects exclude known unawakened copies. Synergy-only effects are excluded. Other conditions may apply.</p>
        </details>
      </div>
    </div>
    <div className={f.actions}>
      <button type="button" className={s.secondary} onClick={() => {
        setQuery(""); toTop(); clear();
      }}>Clear filters</button>
      <div aria-live="polite">
        <button type="button" className={s.primary} onClick={show}>
          {count ? "Show "+count+(count === 1 ? " champion" : " champions") : "No matches · Go back"}
          {eligibleCount < count && <small>{eligibleCount} eligible · {count-eligibleCount} locked</small>}
        </button>
      </div>
    </div>
  </section>;
}
