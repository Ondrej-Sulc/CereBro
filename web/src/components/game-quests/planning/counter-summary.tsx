import { useId, useState } from "react";
import { Check, Info, Sparkles, Star } from "lucide-react";
import type { CounterRow } from "./counter-list";
import { adviceLabels, Portrait } from "./plan-ui";
import type { Planner } from "./use-run-planner";
import c from "./counter-choices.module.css";

// Show additional author advice once. The Wheel's required tags are already
// explained above the assignment, independently of any optional guide.
export function fightAdviceLabels({guide,advice}:Planner,id:string) {
  const hints = adviceLabels(advice?.encounters[id]?.restrictions);
  const required = guide.wheelRules?.[id];
  if (!required) return hints;
  const normalize = (label:string) => label.replace(/^#/,"").replace(/\s*:\s*/g," ").trim().toLowerCase();
  const tags = required.map(normalize);
  return hints.filter(label => {
    const parts = label.split(" + ").map(normalize);
    return label !== "7★" && !(parts.length === tags.length && tags.every(tag => parts.includes(tag)));
  });
}

export function PickSources({rows,total,guided,compact=false}:{
  rows:CounterRow[];total?:number|null;guided:boolean;compact?:boolean;
}) {
  const [open,setOpen] = useState(false);
  const id = useId();
  const players = total && total >= 3 && rows.some(row => row.players) ? total : null;
  if (!players && !guided && !rows.some(row => row.featured)) return null;
  const label = players ? `Picks & usage · ${players.toLocaleString("en-US")} players` : "How picks work";
  return <div className={c.usageNote} data-compact={compact}>
    <button type="button" aria-label={label} title={compact ? label : undefined}
      aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      {!compact && label}
      <Info size={compact ? 16 : 14} aria-hidden="true"/>
    </button>
    <div id={id} hidden={!open}>
      {open && <>
        {guided && <p>The star marks a champion the guide author recommends for this fight.</p>}
        <p>Featured picks come from public plans by this guide’s featured players.</p>
        <p>Percentages show the share of players who picked each counter for this fight in public or shared plans.
          A player can use different counters on different runs. Only picks by at least three players show a percentage.</p>
      </>}
    </div>
  </div>;
}

function Usage({players,total}:{players?:number;total?:number|null}) {
  if (!players || !total) return null;
  const percent = Math.round(100*players/total);
  const label = percent < 1 ? "<1%" : percent === 100 && players < total ? ">99%" : percent+"%";
  const detail = `${players} of ${total} players picked this counter`;
  return <span className={c.usage} title={detail} aria-label={detail}>{label}</span>;
}

type SummaryProps = {
  row:CounterRow;
  total?:number|null;
  guest:boolean;
  readOnly?:boolean;
  picked?:boolean;
  inTeam?:boolean;
  catalog?:boolean;
};

function Ownership({row,guest}:{row:CounterRow;guest:boolean}) {
  const owned = row.copies.filter(copy => copy.owned);
  const best = owned.find(copy => !copy.error && !copy.outside) ?? owned.find(copy => !copy.error) ?? owned[0];
  const manual = row.copies.find(copy => !copy.owned && !copy.error && !copy.outside);
  return <span className={c.ownership}>
    {best ? <span className={!best.error ? c.owned : undefined}>
      Owned · {best.stars}★ R{best.rank}{owned.length > 1 && ` +${owned.length-1}`}
    </span> : !guest && <span>Not in roster</span>}
    {best?.error && row.hasEligible && !best.outside && <span className={c.blocked}>Locked</span>}
    {(best?.outside || row.outside) && <span className={c.outside}>Outside guide</span>}
    {!row.hasEligible ? <span className={c.blocked}>Unavailable</span> :
      !best ? <span>Manual</span> : (best.error || best.outside) && manual && <span>Manual {manual.stars}★</span>}
  </span>;
}

/** Same attribution and usage whether browsing the shortlist or searching the catalog. */
export function CounterSummary({row,total,guest,readOnly,picked,inTeam,catalog}:SummaryProps) {
  const {champion,recommended,featured} = row;
  const suggested = recommended && (!catalog || (row.hasEligible && !row.outside));
  return <>
    <Portrait entry={champion} size={40}/>
    <span className={c.info}>
      <strong>{champion.name}</strong>
      {!readOnly && <Ownership row={row} guest={guest}/>}
      <span className={c.sources}>
        {picked && <span className={c.owned}><Check size={12}/>Picked</span>}
        {catalog && <span>{champion.class[0]+champion.class.slice(1).toLowerCase()}</span>}
        {inTeam && !picked && <span>On team</span>}
        {suggested && <span className={c.recommended}><Star size={12}/>{catalog ? "Suggested" : "Recommended"}</span>}
        {featured && <span className={c.featured}><Sparkles size={12}/>Featured</span>}
      </span>
    </span>
    <Usage players={row.players} total={total}/>
  </>;
}
