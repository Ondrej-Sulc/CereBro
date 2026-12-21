"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { CLASS_ICONS } from "@/app/profile/roster/constants";
import { ChevronLeft, ChevronRight, Plus, Info, Layers, ListChecks, Search, ShieldCheck, ShieldHalf, Sparkles, X } from "lucide-react";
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
    // the suggestions when the strip is above the visible area.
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

type Kind = RunEffect["kind"];
const pageSize = 6;

function normalize(value:string) {
  return value.toLowerCase().replace(/[-_()·]+/g," ").trim().replace(/\s+/g," ");
}

// Match names and qualifiers in either order ("immune bleed", "bleed immune").
// A less common exact name must outrank a popular partial match, even at zero.
function suggestions(index:RunEffectIndex, query:string, kind:Kind | null, counts:number[], selected:number[]) {
  const search = normalize(query);
  const words = search.split(" ");
  const results = index.effects.flatMap((effect,id) => {
    if (kind && kind !== effect.kind) return [];
    const name = normalize(effect.name);
    const group = groups.find(group => group.kind === effect.kind)!;
    const qualifiers = [effect.kind,group.label.toLowerCase(),group.aliases];
    if (effect.direction) qualifiers.push(effect.direction,effect.direction === "unknown" ? "direction" : effect.direction+"s");
    if (!words.every(word => name.includes(word) || qualifiers.some(term => term.startsWith(word)))) return [];
    const term = words.filter(word => !qualifiers.includes(word)).join(" ");
    // Completing "blee" to "Bleed" comes before "Bleed Duration Reduction".
    const rank = !search || name === search ? 0 : name === term ? 1 :
      name.startsWith(term) ? (term && !name.slice(term.length).includes(" ") ? 2 : 3) :
      name.includes(" "+term) ? 4 : 5;
    return [{id,name,rank}];
  });
  const remaining = results.filter(({id}) => !selected.includes(id));
  remaining.sort((a,b) => a.rank-b.rank || counts[b.id]-counts[a.id] || a.name.localeCompare(b.name));
  return {ids:remaining.map(({id}) => id),alreadySelected:results.length > 0 && !remaining.length};
}

function kindLabel(effect:RunEffect) {
  if (effect.kind === "ability" && effect.direction) {
    return "Ability · "+(effect.direction === "unknown" ? "Direction unknown" : effect.direction === "inflict" ? "Inflicts" : "Gains");
  }
  return effect.kind[0].toUpperCase()+effect.kind.slice(1);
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

  const [kind,setKind] = useState<Kind | null>(null);
  const [page,setPage] = useState(0);
  const [highlight,setHighlight] = useState<number | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const resultsId = id+"-suggestions";
  const {ids,alreadySelected} = useMemo(() => index
    ? suggestions(index,query,kind,counts,selected)
    : {ids:[],alreadySelected:false},[index,query,kind,counts,selected]);
  const pages = Math.ceil(ids.length/pageSize);
  const visible = ids.slice(page*pageSize,(page+1)*pageSize);
  const active = highlight !== null && visible.includes(highlight) ? highlight : null;
  const browsing = !query.trim() && !kind;

  // The keyboard can reduce the dialog height after focus. Scroll past the
  // class controls when space is tight, keeping them reachable by scrolling up.
  function revealSearch() {
    const scroller = list.current;
    if (scroller && scroller.clientHeight < 380 && anchor.current && scroller.scrollTop < anchor.current.offsetTop) {
      scroller.scrollTop = anchor.current.offsetTop;
    }
  }
  useLayoutEffect(() => {
    if (!list.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (document.activeElement === input.current) revealSearch();
    });
    observer.observe(list.current);
    return () => observer.disconnect();
  },[]);

  function restart(value:string) {
    setQuery(value);
    setPage(0);
    setHighlight(null);
    if (list.current) list.current.scrollTop = 0;
    revealSearch();
  }
  function choose(effectId:number) {
    toggle(effectId);
    restart("");
  }
  function navigate(next:number) {
    setPage(next);
    setHighlight(null);
    input.current?.focus({preventScroll:true});
    document.getElementById(resultsId)?.scrollIntoView?.({block:"start"});
  }
  function onKeyDown(event:React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape" && query) {
      event.preventDefault();
      event.stopPropagation();
      restart("");
    } else if (event.key === "Enter" && visible.length && (active !== null || query.trim())) {
      event.preventDefault();
      choose(active ?? visible[0]);
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && visible.length) {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const start = active === null ? (direction === 1 ? -1 : 0) : visible.indexOf(active);
      const next = visible[(start+direction+visible.length)%visible.length];
      setHighlight(next);
      document.getElementById(resultsId+next)?.scrollIntoView?.({block:"nearest"});
    }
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
      <div ref={anchor}/>
      <div className={f.tools}>
        <div className={`${s.search} ${f.search}`}>
          <Search size={18} aria-hidden="true"/>
          <input ref={input} role="combobox" aria-label="Find an effect" value={query} autoComplete="off"
            autoCapitalize="none" spellCheck={false} placeholder="Search effects and categories"
            aria-autocomplete="list" aria-expanded={visible.length > 0} aria-controls={resultsId}
            aria-activedescendant={active === null ? undefined : resultsId+active}
            onFocus={revealSearch} onChange={event => restart(event.target.value)} onKeyDown={onKeyDown}
            onBlur={() => setHighlight(null)}/>
          {query && <button type="button" aria-label="Clear effect search" onClick={() => {
            restart("");
            input.current?.focus({preventScroll:true});
          }}><X size={17} aria-hidden="true"/></button>}
        </div>
      </div>
      <div className={f.kinds} role="group" aria-label="Effect type">
        {groups.map(({kind:value,label,Icon}) => <button key={value} type="button" aria-label={label}
          data-kind={value} aria-pressed={kind === value} onClick={() => {
            setKind(kind === value ? null : value);
            restart(query);
            input.current?.focus({preventScroll:true});
          }}>
          <Icon size={16} aria-hidden="true"/>{label}
        </button>)}
      </div>
      <SelectedFilters strip index={index} selected={selected} toggle={toggle}/>
      <div className={f.options}>
        {failed ? <div role="alert">
          Couldn’t load effects. You can still browse champions.
          <button type="button" className={s.secondary} onClick={() => {
            setFailed(false);
            setAttempt(attempt+1);
          }}>Retry</button>
        </div> : !index ? <p role="status">Loading effects…</p> :
          !index.effects.length ? <p role="status">No effects are listed yet.</p> :
          !visible.length ? <p role="status">{alreadySelected ? "Already selected." :
            "No effects match. Try a different name."}</p> :
          <div className={f.caption}>
            <span role="status">{browsing ? "Suggested" : ids.length+(ids.length === 1 ? " result" : " results")}</span>
            <span>Champions</span>
          </div>}
        <div role="listbox" id={resultsId} aria-label="Effect suggestions" hidden={!visible.length}>
          {index && visible.map(effectId => {
            const effect = index.effects[effectId];
            const matches = counts[effectId];
            const optionId = resultsId+effectId;
            return <div key={effectId} id={optionId} role="option" aria-selected={active === effectId}
              aria-label={labelFor(effect)} aria-describedby={optionId+"-count"} data-zero={!matches} data-kind={effect.kind}
              onMouseDown={event => event.preventDefault()} onClick={() => choose(effectId)}>
              <EffectGlyph variant="badge" {...effect} categories={categories[effectId]} size={effect.kind === "category" ? 21 : 28}/>
              <span>{effect.name}<small>{kindLabel(effect)}</small></span>
              <span id={optionId+"-count"} className="sr-only">{matches} matching {matches === 1 ? "champion" : "champions"}</span>
              <strong aria-hidden="true">{matches}</strong>
              <Plus size={16} aria-hidden="true"/>
            </div>;
          })}
        </div>
        {!browsing && pages > 1 && <div className={f.pages}>
          <button type="button" aria-label="Previous suggestions" disabled={page === 0} onClick={() => navigate(page-1)}>
            <ChevronLeft size={16} aria-hidden="true"/> Previous
          </button>
          <span>{page+1} / {pages}</span>
          <button type="button" aria-label="Next suggestions" disabled={page+1 >= pages} onClick={() => navigate(page+1)}>
            Next <ChevronRight size={16} aria-hidden="true"/>
          </button>
        </div>}
        <details className={f.help}>
          <summary><Info size={15} aria-hidden="true"/>How filters work</summary>
          <p>Counts show how many champions would match. One copy must have every selected effect and at least one ability in each selected category.</p>
          <p>Signature-only effects exclude known unawakened copies. Synergy-only effects are excluded. Other conditions may apply.</p>
        </details>
      </div>
    </div>
    <div className={f.actions}>
      <button type="button" className={s.secondary} onClick={() => {
        setKind(null); restart(""); clear();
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
