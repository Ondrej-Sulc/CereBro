"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ListChecks, Search, X } from "lucide-react";
import { EffectGlyph } from "@/components/effect-glyph";
import { loadRunEffects, type RunEffect, type RunEffectIndex } from "@/lib/explorer-quest-runs/effects";
import s from "./plan.module.css";
import f from "./effect-filters.module.css";

const groups = [
  {kind:"category",label:"Categories",aliases:""},
  {kind:"immunity",label:"Immunities",aliases:"immune"},
  {kind:"ability",label:"Abilities",aliases:""},
  {kind:"resistance",label:"Resistances",aliases:"resistant"},
] as const;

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

export function SelectedFilters({index,selected,toggle,removeEligible,strip=false}:Selection & {
  removeEligible?:()=>void; strip?:boolean;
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

  if (!strip && !removeEligible && !selected.length) return null;
  return <div ref={chips} className={f.chips} role="group" aria-label="Selected filters"
    data-strip={strip} tabIndex={strip ? -1 : undefined}>
    {strip && !selected.length && <span><ListChecks size={16} aria-hidden="true"/>Match all effects on one copy</span>}
    {removeEligible && <button type="button" aria-label="Remove Eligible only" onClick={removeEligible}>
      Eligible only<X size={14} aria-hidden="true"/>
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

export function EffectFilters({id,index,selected,toggle,loaded,clear,show,count,eligibleOnly,toggleEligible}:Selection & {
  id:string; loaded:(index:RunEffectIndex)=>void; clear:()=>void; show:()=>void; count:number;
  eligibleOnly:boolean; toggleEligible:()=>void;
}) {
  const [query,setQuery] = useState("");
  const [kind,setKind] = useState<RunEffect["kind"] | "all">("all");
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

  const words = query.trim().toLowerCase().split(/\s+/);
  const hasCategories = index?.effects.some(effect => effect.kind === "category");
  const types = groups.filter(group => group.kind !== "category" || hasCategories);
  const visible = types.filter(group => kind === "all" || kind === group.kind).map(group => ({
    ...group,
    ids:index?.effects.flatMap((effect,id) => {
      if (effect.kind !== group.kind) return [];
      const terms = [effectName(effect),effect.kind,group.label,group.aliases].join(" ").toLowerCase();
      return words.every(word => terms.includes(word)) ? [id] : [];
    }) ?? [],
  })).filter(group => group.ids.length);

  function toTop() {
    if (list.current) list.current.scrollTop = 0;
  }
  return <section id={id} ref={panel} tabIndex={-1} aria-label="Filter by effects" className={f.panel}>
    <div ref={list} className={f.scroller}>
      <div className={f.tools}>
        <label className={s.search}><Search size={16} aria-hidden="true"/>
          <input type="search" aria-label="Find an effect" value={query} placeholder="Find an effect or category"
            onChange={event => {setQuery(event.target.value); toTop();}}/>
        </label>
        <div className={f.kinds} role="group" aria-label="Effect type" data-categories={hasCategories}>
          <button type="button" aria-label="All effects" aria-pressed={kind === "all"}
            onClick={() => {setKind("all"); toTop();}}>All</button>
          {types.map(group => <button key={group.kind} type="button" aria-pressed={kind === group.kind}
            onClick={() => {setKind(group.kind); toTop();}}>{group.label}</button>)}
        </div>
      </div>
      <div className={f.options}>
        <div className={f.summary}>
          <label className={f.eligible}>
            <input type="checkbox" checked={eligibleOnly} aria-label="Eligible only" onChange={toggleEligible}/>
            Eligible only
            <span>Hide locked champions</span>
          </label>
          <SelectedFilters strip index={index} selected={selected} toggle={toggle}/>
          <p>Signature-only effects exclude known unawakened copies. Other conditions may apply. Synergy-only effects are excluded.</p>
        </div>
        {failed ? <div role="alert">
          Couldn’t load effects. You can still browse champions.
          <button type="button" className={s.secondary} onClick={() => {
            setFailed(false);
            setAttempt(attempt+1);
          }}>Retry</button>
        </div> : !index ? <p role="status">Loading effects…</p> :
          !index.effects.length ? <p role="status">No effects are listed yet.</p> :
          !visible.length ? <p role="status">No effects match. Try a different name or effect type.</p> :
          visible.map(group => <fieldset key={group.kind}>
            <legend>{group.label}</legend>
            {group.kind === "category" && <p>Match any ability in each selected category.</p>}
            <div className={f.checks}>
              {group.ids.map(id => <label key={id}>
                <input type="checkbox" checked={selected.includes(id)} aria-label={labelFor(index.effects[id])}
                  onChange={() => toggle(id)}/>
                <EffectGlyph variant="badge" {...index.effects[id]} categories={categories[id]} size={group.kind === "category" ? 16 : 23}/>{effectName(index.effects[id])}
              </label>)}
            </div>
          </fieldset>)}
      </div>
    </div>
    <div className={f.actions}>
      <button type="button" className={s.secondary} onClick={() => {
        setQuery(""); setKind("all"); toTop(); clear();
      }}>Clear filters</button>
      <span aria-live="polite">
        <button type="button" className={s.primary} onClick={show}>Show {count} {count === 1 ? "champion" : "champions"}</button>
      </span>
    </div>
  </section>;
}
