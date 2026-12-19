"use client";

import { memo, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, LockKeyhole } from "lucide-react";
import type { RunPick } from "@/lib/explorer-quest-runs/types";
import type { CounterRow } from "./counter-list";
import { CounterSummary } from "./counter-summary";
import type { PickCandidate, PickKind } from "./pick-candidates";
import { championLabel } from "./plan-ui";
import type { Planner } from "./use-run-planner";
import c from "./counter-choices.module.css";
import s from "./plan.module.css";

type Copy = PickCandidate["copies"][number];

function copyLabel(name:string,copy:Copy) {
  return `${name}, ${copy.stars} stars, ${copy.owned ? "owned rank " + copy.rank : "hypothetical"}`
    + (copy.outside ? ", outside guide" : "");
}

function RarityOptions({ label, copies, selectedStars, onChoose, onBlocked, outside = false }: {
  label:string; copies:PickCandidate["copies"]; selectedStars?:number | null;
  outside?:boolean;
  onChoose:(stars:number)=>void; onBlocked:(message:string)=>void;
}) {
  const [expanded,setExpanded] = useState(false);
  const teamId = useId();
  const locked = copies.filter(copy => !copy.owned && copy.error);
  const visible = copies.filter(copy => copy.owned || !copy.error);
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
      {copy.error ? <LockKeyhole size={11}/> : selected ? <Check size={12}/> : null}
      {copy.stars}★<small>{copy.owned ? `R${copy.rank}` : "Manual"}</small>
      {copy.teamCopy && <small id={teamId+"-"+copy.stars}>On team</small>}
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
type Item = Controls & { row:CounterRow; picked:RunPick | null; close:()=>void };

function CopyOptions({planner,kind,row,picked,close,onPicked}:Item) {
  const panel = useRef<HTMLDivElement>(null);
  const {champion,copies,reason} = row;
  const [stars,setStars] = useState<number | null>(picked?.championId === champion.id ? picked.stars : null);
  const [why,setWhy] = useState("");
  const copy = copies.find(c => c.stars === stars && !c.error);
  const unchanged = picked?.championId === champion.id && picked.stars === stars;
  const quickPick = !picked && copies.some(c => c.owned && !c.error && !c.outside);
  const paired = kind === "counter" && planner.pairedPrefight && planner.focused &&
    planner.selections[planner.focused.id]?.prefight;
  const clears = (stars:number) => paired && (paired.championId !== champion.id || paired.stars !== stars);
  const losesPrefight = copy && clears(copy.stars);
  const currentName = championLabel(picked ? planner.champions.find(c => c.id === picked.championId) : undefined);
  const confirm = onPicked ? "Replace counter" : picked ? `Replace ${currentName}` : `Use ${champion.name} as counter`;
  const showConfirm = onPicked ? losesPrefight : !quickPick || copy || why;
  const role = kind === "counter" ? "Counter" : kind === "prefight" ? "Pre-fight" : "Synergy";
  useLayoutEffect(() => {
    panel.current?.scrollIntoView?.({block:"nearest"});
  },[why,losesPrefight]);

  function assign(stars:number) {
    if (!planner.canEdit || !copies.some(c => c.stars === stars && !c.error)) return;
    planner.pick(kind,{championId:champion.id,stars});
    if (onPicked) onPicked();
    else close();
  }
  return <div ref={panel} className={s.counterOptions} role="group" aria-label={`${role} options for ${champion.name}`}>
    <strong>{champion.name} · {champion.class[0]+champion.class.slice(1).toLowerCase()}</strong>
    {reason ? <BlockedCopies row={row}/> : <>
      <RarityOptions copies={copies} label={champion.name} selectedStars={stars} outside={row.outside}
        onChoose={value => {
          const selected = copies.find(c => c.stars === value);
          if (!selected || selected.error) return;
          // The catalog already asks for an explicit rarity. Inline manual
          // choices and replacements also ask for confirmation before editing.
          if (!clears(value) && (onPicked || (!picked && selected.owned && !selected.outside))) {
            assign(value);
            return;
          }
          setWhy(""); setStars(value);
        }}
        onBlocked={message => {setWhy(message);setStars(null);}}/>
      {copies.some(c => !c.owned && !c.error) && <p className={s.subtle}>Manual copies are hypothetical.</p>}
      {(copy?.outside || row.outside) && <p className={s.guideHints}>Outside guide · This copy is allowed for your run.</p>}
      {why && <p role="status" className={s.warning}>{why}</p>}
      {losesPrefight && <p role="status" className={s.warning}>Replacing this counter also clears its pre-fight.</p>}
    </>}
    <div className={s.confirmCounter}>
      <button className={s.secondary} type="button" aria-label={`Cancel ${role.toLowerCase()} change`} onClick={close}>Cancel</button>
      {!reason && showConfirm && <button className={s.primary} type="button" aria-label={confirm}
        disabled={!planner.canEdit || !copy || unchanged} onClick={() => {
          if (!copy || unchanged) return;
          assign(copy.stars);
        }}>{confirm}</button>}
    </div>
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
  // Only a single unambiguous owned copy can be assigned from the tile.
  // Never pick a manual rarity or clear a paired pre-fight with one tap.
  const only = copies.length === 1 ? copies[0] : null;
  const paired = kind === "counter" && planner.pairedPrefight && focused && selections[focused.id]?.prefight;
  const direct = onPicked && !picked && !paired && only?.owned && !only.error && !only.outside;
  const role = kind === "prefight" ? "pre-fight" : kind;
  const summary = <CounterSummary row={row} total={total} guest={!profileId} readOnly={readOnly}
    inTeam={team.has(champion.id)} picked={active} selectedStars={active ? picked.stars : null} ownedOnly={ownedOnly}/>;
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
          aria-label={direct ? copyLabel(champion.name,only) : `View ${champion.name} ${role} options`}
          aria-describedby={id} onKeyDown={escape}
          onClick={() => {
            if (direct) {
              planner.pick(kind,{championId:champion.id,stars:only.stars});
              onPicked();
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
