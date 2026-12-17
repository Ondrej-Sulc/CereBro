"use client";

import { useMemo, useState } from "react";
import { Check, LockKeyhole, Search, Star, Users } from "lucide-react";
import { validateGuidePick } from "@/lib/explorer-planning/guide-rules";
import { runChampionStars, toRunRosterEntry } from "@/lib/explorer-quest-runs/champion";
import { unlimitedSwapsSelectionConflictReason, type QuestSelectionAssignment } from "@/lib/player-quest-selection";
import type { RunChampion } from "@/lib/explorer-quest-runs/types";
import { activeTeam, type Draft } from "./run-draft";
import { PlanDialog, Portrait, guideLabels, restrictionLabels } from "./plan-ui";
import type { Planner } from "./use-run-planner";
import s from "./plan.module.css";

export type PickKind = "counter" | "prefight" | "synergy";
type Filter = "all" | "owned" | "team" | "suggested";

function candidate(champion: RunChampion, draft: Draft, kind: PickKind, occupied: Set<number>, limit: number,
  swaps:QuestSelectionAssignment[] | null) {
  const role = kind === "counter" ? "prefight" : "counter";
  const fight = kind !== "synergy" ? draft.focus : null;
  let reason: string | null = null;
  if (!swaps && fight && draft.selections[fight]?.[role]?.championId === champion.id) {
    reason = "Use different champions for the counter and pre-fight.";
  } else if (kind === "synergy" && draft.synergyChampionIds.includes(champion.id)) {
    reason = "Already on the team for synergy.";
  } else if (occupied.size >= limit && !occupied.has(champion.id)) {
    reason = `The team has ${limit} champions. Free a slot to add another.`;
  }
  const copies = runChampionStars(champion).map(stars => {
    const entry = toRunRosterEntry(champion, stars);
    const check = validateGuidePick(draft.guide, entry, fight, kind);
    const conflict = swaps && fight ? unlimitedSwapsSelectionConflictReason({
      encounters:swaps,
      replacement:{
        field:kind === "counter" ? "selectedChampionId" : "prefightChampionId",
        questEncounterId:fight, championId:champion.id, championStars:stars,
      },
    }) : null;
    return { stars, rank:entry.rank, owned:!entry.isUnowned, error:reason ?? conflict ?? (check.valid ? null : check.reason) };
  }).sort((a,b) => Number(b.owned)-Number(a.owned) || b.stars-a.stars);
  const hasEligible = copies.some(copy => !copy.error);
  return { champion, copies, hasEligible, owned:copies.some(copy => copy.owned && !copy.error),
    reason:hasEligible ? null : copies[0]?.error ?? "No playable rarity is recorded." };
}

export function RosterPicker({ planner, kind, close }: { planner:Planner; kind:PickKind; close:()=>void }) {
  const { champions, draft, focused, guide, limit, team, pick } = planner;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [classFilter, setClassFilter] = useState("");
  const [more, setMore] = useState(24);
  const [why, setWhy] = useState<string | null>(null);
  const fight = kind === "synergy" ? null : focused;
  const suggestions = useMemo(() => new Set(kind === "counter" && fight
    ? guide.encounters[fight.id]?.counterIds ?? [] : []), [fight, guide, kind]);
  const picked = fight && kind !== "synergy" ? draft.selections[fight.id]?.[kind] : null;
  const classes = useMemo(() => [...new Set(champions.map(champion => champion.class))].sort(), [champions]);
  const candidates = useMemo(() => {
    const occupied = activeTeam(draft, kind === "synergy" || !fight ? undefined : { fightId:fight.id, role:kind });
    const swaps = draft.guide.unlimitedSwaps ? draft.route.encounters.map(({id}) => {
      const counter = draft.selections[id]?.counter;
      return {questEncounterId:id, selectedChampionId:counter?.championId, selectedChampionStars:counter?.stars};
    }) : null;
    const rank = (value: ReturnType<typeof candidate>) => Number(value.hasEligible) * 100 +
      Number(value.owned) * 10 + Number(occupied.has(value.champion.id)) * 3 +
      Number(suggestions.has(value.champion.id));
    return champions.map(champion => candidate(champion, draft, kind, occupied, limit, swaps))
      .sort((a,b) => rank(b) - rank(a));
  }, [champions, draft, kind, fight, limit, suggestions]);
  const term = query.trim().toLowerCase();
  const matches = candidates.filter(({ champion }) => {
    if (filter === "owned" && !champion.owned.length) return false;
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
      <p className={s.subtle}>Choose a rarity. Owned copies include a rank. Other copies are hypothetical.</p>
      {why && <p className={s.warning} role="status">{why}</p>}
    </div>
    <div className={s.dialogBody}>
      {!matches.length && <p className={s.empty}>No champions match these filters.</p>}
      <ul className={s.catalog} aria-label="Available champions">
        {matches.slice(0,more).map(({ champion, copies, reason }) => {
          const label = champion.name;
          return <li key={champion.id} data-eligible={!reason}>
            <Portrait entry={champion} size={42}/>
            <div className={s.championInfo}>
              <strong>{label}</strong>
              <small>{champion.class[0] + champion.class.slice(1).toLowerCase()}
                {team.has(champion.id) && <span><Users size={11}/>Team</span>}
                {suggestions.has(champion.id) && <span><Star size={11}/>Suggested</span>}</small>
              {reason && <p>{reason}</p>}
            </div>
            {!reason && <div className={s.copies}>
              {copies.filter(copy => filter !== "owned" || copy.owned).map(copy => {
                const description = `${label}, ${copy.stars} stars, ${copy.owned ? "owned rank " + copy.rank : "hypothetical"}`;
                const selected = picked?.championId === champion.id && picked.stars === copy.stars;
                return <button key={copy.stars} type="button" data-owned={copy.owned}
                  aria-disabled={Boolean(copy.error)} aria-pressed={selected}
                  aria-label={copy.error ? `${description}, ${copy.error}` : description}
                  title={copy.error ?? description}
                  onClick={() => {
                    if (copy.error) { setWhy(`${label} · ${copy.stars}★ — ${copy.error}`); return; }
                    pick(kind,{ championId:champion.id, stars:copy.stars }); close();
                  }}>
                  {copy.error ? <LockKeyhole size={11}/> : selected ? <Check size={12}/> : null}
                  {copy.stars}★<small>{copy.owned ? `R${copy.rank}` : "Manual"}</small>
                </button>;
              })}
            </div>}
          </li>;
        })}
      </ul>
      {matches.length > more && <button type="button" className={s.secondary} onClick={() => setMore(n => n + 36)}>More champions · {matches.length - more} left</button>}
    </div>
  </PlanDialog>;
}
