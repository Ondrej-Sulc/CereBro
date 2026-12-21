"use client";

import { memo, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, LockKeyhole, X } from "lucide-react";
import type { RunPick } from "@/lib/explorer-quest-runs/types";
import type { CounterRow } from "./counter-list";
import { CounterSummary } from "./counter-summary";
import type { PickCandidate, PickKind } from "./pick-candidates";
import type { Planner } from "./use-run-planner";
import c from "./counter-choices.module.css";
import s from "./plan.module.css";

type Copy = PickCandidate["copies"][number];

// Candidates are already sorted by descending rarity within each ownership group.
// The optional guide can break ties within a player's roster, never exclude it.
function preferredCounter(copies:Copy[]) {
  const legal = copies.filter(copy => !copy.error);
  return legal.find(copy => copy.owned && !copy.outside) ?? legal.find(copy => copy.owned)
    ?? legal.find(copy => !copy.outside) ?? legal[0];
}

function clearsPrefight(planner:Planner,kind:PickKind,championId:number,stars:number) {
  const paired = kind === "counter" && planner.pairedPrefight && planner.focused &&
    planner.selections[planner.focused.id]?.prefight;
  return paired && (paired.championId !== championId || paired.stars !== stars);
}

function copyLabel(name:string,copy:Copy) {
  return `${name}, ${copy.stars} stars, ${copy.owned ? "owned rank " + copy.rank : "hypothetical"}`
    + (copy.outside ? ", outside guide" : "");
}

function RarityOptions({ label, copies, selectedStars, onChoose, onBlocked }: {
  label:string; copies:PickCandidate["copies"]; selectedStars?:number | null;
  onChoose:(stars:number)=>void; onBlocked:(message:string)=>void;
}) {
  const [expanded,setExpanded] = useState(false);
  const teamId = useId();
  const locked = copies.filter(copy => !copy.owned && copy.error);
  const eligible = copies.filter(copy => !copy.error);
  const blockedOwned = copies.filter(copy => copy.owned && copy.error);
  const toggle = `${expanded ? "Hide" : "Show"} ${locked.length} locked ${locked.length === 1 ? "rarity" : "rarities"} for ${label}`;
  function option(copy:PickCandidate["copies"][number]) {
    const description = copyLabel(label,copy);
    const selected = selectedStars === copy.stars;
    return <button key={copy.stars} type="button" data-owned={copy.owned}
      aria-disabled={Boolean(copy.error)} aria-pressed={selected}
      aria-label={copy.error ? `${description}, ${copy.error}` : description}
      aria-describedby={copy.teamCopy ? teamId+"-"+copy.stars : undefined}
      title={copy.error ?? description}
      onClick={() => {
        if (copy.error) { onBlocked(`${label} · ${copy.stars}★ — ${copy.error}`); return; }
        onChoose(copy.stars);
      }}>
      <strong>{copy.stars}★</strong>
      <span>{copy.owned ? `Owned · R${copy.rank}` : "Manual"}
        {copy.teamCopy && <small id={teamId+"-"+copy.stars}>On team</small>}
        {copy.outside && <small className={c.outside}>Outside guide</small>}
      </span>
      {copy.error ? <LockKeyhole size={15}/> : selected ? <Check size={17} strokeWidth={3}/> : null}
    </button>;
  }
  return <div className={c.rarities} role="group" aria-label={`Rarity for ${label}`}>
    {eligible.map(option)}
    {blockedOwned.map(option)}
    {locked.length > 0 && <button type="button" className={c.lockedToggle} aria-expanded={expanded}
      aria-label={toggle} onClick={() => setExpanded(!expanded)}>
      <LockKeyhole size={13}/>{locked.length} {blockedOwned.length ? "more locked" : "locked"}<ChevronDown size={14}/>
    </button>}
    {expanded && locked.map(option)}
  </div>;
}

function BlockedCopies({row}:{row:PickCandidate}) {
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

type Controls = {
  planner:Planner;
  kind:PickKind;
  /** A catalog pick closes its dialog. Inline suggestions stay on the fight. */
  onPicked?:()=>void;
};
type Item = Controls & { row:PickCandidate; picked:RunPick | null; close:()=>void };

export function CopyOptions({planner,kind,row,picked,close,onPicked}:Item) {
  const panel = useRef<HTMLDivElement>(null);
  const {champion,copies,reason} = row;
  const [pending,setPending] = useState<number | null>(null);
  const [why,setWhy] = useState("");
  const currentStars = picked?.championId === champion.id ? picked.stars : null;
  const role = kind === "counter" ? "Counter" : kind === "prefight" ? "Pre-fight" : "Synergy";
  useLayoutEffect(() => {
    panel.current?.scrollIntoView?.({block:"nearest"});
  },[why,pending]);

  function assign(stars:number) {
    if (!planner.canEdit || !copies.some(c => c.stars === stars && !c.error)) return;
    if (currentStars !== stars) planner.pick(kind,{championId:champion.id,stars});
    if (onPicked) onPicked();
    else close();
  }
  return <div ref={panel} className={c.starPanel} role="group" aria-label={`${role} options for ${champion.name}`}
    onKeyDown={event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }}>
    <header>
      <strong>{champion.name}</strong>
      <button type="button" aria-label={`Cancel ${role.toLowerCase()} change`} onClick={close}><X size={17}/></button>
    </header>
    {reason ? <BlockedCopies row={row}/> : <>
      <RarityOptions copies={copies} label={champion.name} selectedStars={pending ?? currentStars}
        onChoose={value => {
          if (!clearsPrefight(planner,kind,champion.id,value)) return assign(value);
          setWhy(""); setPending(value);
        }}
        onBlocked={message => {setWhy(message);setPending(null);}}/>
      {why && <p role="status" className={s.warning}>{why}</p>}
      {pending !== null && <>
        <p role="status" className={s.warning}>Replacing this counter also clears its pre-fight.</p>
        <button className={s.primary} type="button" disabled={!planner.canEdit}
          onClick={() => assign(pending)}>Replace counter</button>
      </>}
    </>}
  </div>;
}

type GridControls = Controls & {
  ownedOnly?:boolean;
  total?:number | null;
  setPreview:(id:number | null)=>void;
};

const ChampionTile = memo(function ChampionTile({
  row,planner,kind,total,open,setPreview,onPicked,ownedOnly,
}:GridControls & {row:CounterRow; open:boolean}) {
  const {champion,copies} = row;
  const {readOnly,canEdit,focused,profileId,selections,team} = planner;
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const picked = focused && kind !== "synergy" ? selections[focused.id]?.[kind] ?? null : null;
  const active = picked?.championId === champion.id &&
    (picked.stars == null || copies.some(copy => copy.stars === picked.stars));
  const only = copies.length === 1 ? copies[0] : null;
  const preferred = kind === "counter" ? preferredCounter(copies) : null;
  const direct = kind === "counter"
    ? !active && preferred && !clearsPrefight(planner,kind,champion.id,preferred.stars) && preferred
    : onPicked && !picked && only?.owned && !only.error && !only.outside && only;
  const role = kind === "prefight" ? "pre-fight" : kind;
  const summary = <CounterSummary row={row} total={total} guest={!profileId} readOnly={readOnly}
    inTeam={team.has(champion.id)} picked={active} selectedStars={active ? picked.stars : null}
    defaultCopy={preferred} ownedOnly={ownedOnly}/>;
  function close() {
    setPreview(null);
    trigger.current?.focus({preventScroll:true});
  }
  function escape(event:KeyboardEvent) {
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }
  return <>
    <li data-eligible={row.hasEligible} data-picked={active} data-expanded={open}>
      {readOnly ? <div className={c.tile} data-recommended={row.recommended}>{summary}</div> :
        <button type="button" className={c.tile} disabled={!canEdit} ref={trigger}
          data-owned={copies.some(copy => copy.owned)} data-recommended={row.recommended}
          aria-expanded={direct ? undefined : open} aria-controls={open ? id+"-copies" : undefined}
          aria-label={direct ? (kind === "counter" ? "Pick " : "")+copyLabel(champion.name,direct) : `View ${champion.name} ${role} options`}
          aria-describedby={id} onKeyDown={escape}
          onClick={() => {
            if (direct) {
              planner.pick(kind,{championId:champion.id,stars:direct.stars});
              if (onPicked) onPicked();
              else close();
            } else setPreview(open ? null : champion.id);
          }}>
          <span className={c.summary} id={id}>{summary}</span>
        </button>}
    </li>
    {open && !readOnly && <li role="presentation" className={c.detail} id={id+"-copies"} onKeyDown={escape}>
      <CopyOptions key={`${picked?.championId}:${picked?.stars}`} planner={planner} kind={kind}
        row={row} picked={picked} close={close} onPicked={onPicked}/>
    </li>}
  </>;
});

export function ChampionGrid({id,rows,label,preview,...controls}:GridControls & {
  id?:string; rows:CounterRow[]; label:string; preview:number | null;
}) {
  return <ul id={id} className={c.grid} aria-label={label}>
    {rows.map(row => <ChampionTile key={row.champion.id} row={row} open={preview === row.champion.id} {...controls}/>)}
  </ul>;
}
