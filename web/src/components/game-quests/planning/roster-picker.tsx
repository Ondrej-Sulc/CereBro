"use client";

import { useMemo, useState } from "react";
import { Check, LockKeyhole, Search, Star, Users } from "lucide-react";
import { pickCandidates, type PickCandidate, type PickKind } from "./pick-candidates";
import { PlanDialog, Portrait, adviceLabels, guideLabels, restrictionLabels } from "./plan-ui";
import type { Planner } from "./use-run-planner";
import s from "./plan.module.css";

type Filter = "all" | "owned" | "team" | "suggested";

export function RarityOptions({ label, copies, selectedStars, onChoose, onBlocked, outside = false }: {
  label:string; copies:PickCandidate["copies"]; selectedStars?:number | null;
  outside?:boolean;
  onChoose:(stars:number)=>void; onBlocked:(message:string)=>void;
}) {
  return <div className={s.copies} role="group" aria-label={`Rarity for ${label}`}>
    {copies.map(copy => {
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
    })}
  </div>;
}

export function RosterPicker({ planner, kind, close }: { planner:Planner; kind:PickKind; close:()=>void }) {
  const { champions, draft, focused, guide, guidance, advice, limit, team, pick } = planner;
  const [query, setQuery] = useState("");
  const [selectedFilter, setFilter] = useState<Filter>("all");
  const [classFilter, setClassFilter] = useState("");
  const [more, setMore] = useState(24);
  const [why, setWhy] = useState<string | null>(null);
  const fight = kind === "synergy" ? null : focused;
  const suggestions = useMemo(() => new Set(kind === "counter" && fight
    ? guidance.get(fight.id)?.counterIds ?? [] : []), [fight, guidance, kind]);
  const filter = selectedFilter === "suggested" && !suggestions.size ? "all" : selectedFilter;
  const picked = fight && kind !== "synergy" ? draft.selections[fight.id]?.[kind] : null;
  const classes = useMemo(() => [...new Set(champions.map(champion => champion.class))].sort(), [champions]);
  const candidates = useMemo(() => {
    // Score only visible copies. A hypothetical 7★ must not qualify an owned 6★.
    const pool = filter === "owned"
      ? champions.filter(champion => champion.owned.length).map(champion => ({...champion,obtainable:[]}))
      : champions;
    const {occupied, candidates} = pickCandidates(pool,draft,kind,limit,advice,filter === "suggested");
    const rank = (value: PickCandidate) => Number(value.hasEligible) * 100 +
      Number(value.owned) * 10 + Number(occupied.has(value.champion.id)) * 3 +
      Number(suggestions.has(value.champion.id));
    return candidates.sort((a,b) => rank(b) - rank(a));
  }, [champions, draft, kind, limit, suggestions, advice, filter]);
  const term = query.trim().toLowerCase();
  const matches = candidates.filter(({ champion }) => {
    if (filter === "team" && !team.has(champion.id)) return false;
    if (filter === "suggested" && !suggestions.has(champion.id)) return false;
    if (classFilter && champion.class !== classFilter) return false;
    return !term || [champion.name, ...champion.tags].some(name => name.toLowerCase().includes(term));
  });
  const title = kind === "synergy" ? "Add a synergy champion" :
    `${kind === "counter" ? "Counter" : "Pre-fight"} for ${fight?.name ?? "this fight"}`;
  const filters: [Filter,string][] = [["all","All"]];
  if (champions.some(champion => champion.owned.length)) filters.push(["owned","My roster"]);
  if (team.size) filters.push(["team","Team"]);
  if (suggestions.size) filters.push(["suggested","Suggested"]);
  const restrictions = [...new Set([
    ...guideLabels(guide), guide.championRequirement?.label,
    ...(fight ? restrictionLabels(guide.encounters[fight.id]?.restrictions) : []),
  ].filter(Boolean))];
  const nativeSeven = guide.championRequirement?.resolved && guide.championRequirement.groups.every(group => group.includes("t7"));
  const guideHints = kind === "counter" && advice && fight ? [
    ...adviceLabels(advice.restrictions),...adviceLabels(advice.encounters[fight.id]?.restrictions),
  ].filter(label => !nativeSeven || label !== "7★") : [];

  return <PlanDialog title={title} close={close}>
    <div className={s.pickerControls}>
      <div className={s.searchRow}>
        <label className={s.search}><Search size={16} aria-hidden="true"/>
          <input type="search" aria-label="Find a champion" value={query} placeholder="Search champions or tags"
            onChange={event => { setQuery(event.target.value); setMore(24); setWhy(null); }}/>
        </label>
        <select aria-label="Champion class" value={classFilter} onChange={event => { setClassFilter(event.target.value); setMore(24); }}>
          <option value="">All classes</option>
          {classes.map(c => <option key={c} value={c}>{c[0]+c.slice(1).toLowerCase()}</option>)}
        </select>
      </div>
      {filters.length > 1 && <div className={s.filters} role="group" aria-label="Champion filters">
        {filters.map(([id,label]) => <button key={id} type="button" aria-pressed={filter === id}
          onClick={() => {setFilter(id); setMore(24); setWhy(null);}}>{label}</button>)}
      </div>}
      {restrictions.length > 0 && <p className={s.rules}>{restrictions.join(" · ")}</p>}
      {guideHints.length > 0 && <p className={s.subtle}>For this guide · {guideHints.join(" · ")}</p>}
      <p className={s.subtle}>Choose a rarity. Owned copies include a rank. Other copies are hypothetical.</p>
      {why && <p className={s.warning} role="status">{why}</p>}
    </div>
    <div className={s.dialogBody}>
      {!matches.length && <p className={s.empty}>No champions match these filters.</p>}
      <ul className={s.catalog} aria-label="Available champions">
        {matches.slice(0,more).map(({ champion, copies, reason, outside, hasEligible }) => {
          const label = champion.name;
          return <li key={champion.id} data-eligible={!reason}>
            <Portrait entry={champion} size={42}/>
            <div className={s.championInfo}>
              <strong>{label}</strong>
              <small>{champion.class[0] + champion.class.slice(1).toLowerCase()}
                {team.has(champion.id) && <span><Users size={11}/>Team</span>}
                {outside && !reason && <span>Outside guide</span>}
                {suggestions.has(champion.id) && !outside && hasEligible && <span><Star size={11}/>Suggested</span>}</small>
              {reason && <p>{reason}</p>}
            </div>
            {!reason && <RarityOptions label={label} outside={outside} copies={copies}
              selectedStars={picked?.championId === champion.id ? picked.stars : null} onBlocked={setWhy}
              onChoose={stars => { pick(kind,{ championId:champion.id, stars }); close(); }}/>}
          </li>;
        })}
      </ul>
      {matches.length > more && <button type="button" className={s.secondary} onClick={() => setMore(n => n + 36)}>More champions · {matches.length - more} left</button>}
    </div>
  </PlanDialog>;
}
