import { useId, useState } from "react";
import Image from "next/image";
import { Check, Info, LockKeyhole, Sparkles, Star, UserRound } from "lucide-react";
import { CLASS_ICONS } from "@/app/profile/roster/constants";
import { getChampionClassColors } from "@/lib/championClassHelper";
import type { CounterRow } from "./counter-list";
import { adviceLabels } from "./plan-ui";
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

export function PickSources({rows,total,guided,compact=false,classicSnapshotAt}:{
  rows:CounterRow[];total?:number|null;guided:boolean;compact?:boolean;classicSnapshotAt?:string;
}) {
  const [open,setOpen] = useState(false);
  const id = useId();
  const players = total && total >= 3 && rows.some(row => row.players) ? total : null;
  const featured = rows.some(row => row.featured);
  if (!players && !guided && !featured) return null;
  const date = classicSnapshotAt && (players || featured)
    ? new Date(classicSnapshotAt).toLocaleDateString("en-GB",{dateStyle:"medium",timeZone:"UTC"}) : null;
  const counts = players && players.toLocaleString("en-US")+" players";
  const label = date ? `Classic · ${date} UTC${counts ? " · "+counts : ""}` :
    counts ? "Usage · "+counts : "How picks work";
  return <div className={c.usageNote} data-compact={compact}>
    <button type="button" aria-label={label} title={compact ? label : undefined}
      aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      {!compact && label}
      <Info size={compact ? 16 : 14} aria-hidden="true"/>
    </button>
    <div id={id} hidden={!open}>
      {open && <>
        {guided && <p>The star marks a champion the guide author recommends for this fight.</p>}
        <p>Featured picks come from public Classic plans by this guide’s featured players.</p>
        <p>Percentages show the share of players who chose each counter for this fight in {date ?
          "Classic plans across the published guides" : "public or shared plans"}.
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
  selectedStars?:number | null;
  defaultCopy?:CounterRow["copies"][number] | null;
  ownedOnly?:boolean;
  inTeam?:boolean;
};

function Ownership({row,guest,selectedStars,defaultCopy,ownedOnly}:Pick<SummaryProps,"row"|"guest"|"selectedStars"|"defaultCopy"|"ownedOnly">) {
  const owned = row.copies.filter(copy => copy.owned);
  const selected = row.copies.find(copy => copy.stars === selectedStars);
  const best = owned.find(copy => copy.stars === selectedStars) ??
    owned.find(copy => !copy.error && !copy.outside) ?? owned.find(copy => !copy.error) ?? owned[0];
  const shown = selected ?? defaultCopy;
  return <span className={c.ownership} data-owned-only={ownedOnly}>
    {best ? <span className={`${c.copyLabel} ${best.error ? c.blocked : c.owned}`}>
      <span className={ownedOnly ? "sr-only" : undefined}>Owned<span className="sr-only"> · </span></span>
      <b>{best.error && <LockKeyhole size={11} aria-label="Locked"/>}{best.stars}★ R{best.rank}</b>
    </span> : !guest && <span>{row.champion.owned.length ? "Other rarity owned" : "Not in roster"}</span>}
    {(shown?.outside ?? best?.outside ?? row.outside) && <span className={c.outside}>Outside guide</span>}
    {!row.hasEligible ? <span className={c.blocked}>Unavailable</span> :
      shown && !shown.owned ? <span>Manual {shown.stars}★</span> :
      !best && guest && <span>Manual</span>}
  </span>;
}

/** Same attribution and usage whether browsing the fight or searching the catalog. */
export function CounterSummary({row,total,guest,readOnly,picked,selectedStars,defaultCopy,inTeam,ownedOnly}:SummaryProps) {
  const {champion,recommended,featured,copies} = row;
  const owned = copies.filter(copy => copy.owned).length;
  const onTeam = copies.filter(copy => copy.teamCopy);
  const showTeam = inTeam && onTeam.length > 0;
  const className = champion.class[0]+champion.class.slice(1).toLowerCase();
  const color = getChampionClassColors(champion.class).color;
  return <>
    <span className={c.art} style={{backgroundImage:`linear-gradient(145deg,${color}55,#0a1727)`}}>
      {champion.imageUrl ? <Image className={c.portrait} src={champion.imageUrl} width={128} height={128}
        alt="" unoptimized/> : <UserRound size={32} aria-hidden="true"/>}
      <span className={c.classIcon} title={className}>
        <Image src={CLASS_ICONS[champion.class]} width={15} height={15} alt={className} unoptimized/>
      </span>
      <span className={c.marks}>
        {recommended && <span className={c.recommended} title="Recommended by the guide">
          <Star fill="currentColor" size={13}/><span className="sr-only">Recommended</span>
        </span>}
        {!readOnly && row.reason && <span className={c.blocked} title={row.reason}>
          <LockKeyhole size={13}/><span className="sr-only">{row.reason}</span>
        </span>}
        {!readOnly && owned > 1 && <span className={c.owned} title={`${owned} owned copies`}>+{owned-1}</span>}
      </span>
      <Usage players={row.players} total={total}/>
      {picked ? <span className={c.picked}>
        <Check size={13} strokeWidth={3.5} aria-hidden="true"/><span className="sr-only">Picked</span>
      </span> :
        showTeam && <span className={c.inTeam} title={`On team at ${onTeam.map(copy => copy.stars+"★").join(", ")}`}>
          {onTeam.length > 1 && onTeam.length === copies.length ? "On team" : `Team ${onTeam[0].stars}★`}
        </span>}
    </span>
    <span className={c.info}>
      <strong title={champion.name}>{champion.name}</strong>
      {!readOnly && <Ownership row={row} guest={guest} selectedStars={selectedStars} defaultCopy={defaultCopy} ownedOnly={ownedOnly}/>}
      {row.conditional && <small className={c.outside} title="A selected effect requires specific conditions">Conditional</small>}
      {featured && <span className={c.featured}><Sparkles size={11}/>Featured</span>}
    </span>
  </>;
}
