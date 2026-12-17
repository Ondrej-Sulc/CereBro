import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Flag, LockKeyhole, Star, X } from "lucide-react";
import Image from "next/image";
import { coordinateKey, type QuestMap } from "@cerebro/core/domain/game-quests";
import type { QuestMapLabelBox, QuestMapLabelObstacles } from "@cerebro/core/domain/game-quests/board";
import type { QuestSpawnRegionLayer } from "@cerebro/core/domain/game-quests/spawn-regions";
import type { BranchLabel, PlanMap } from "./plan-map";
import { planCallouts, type Callout, type CalloutBoard, type CalloutViewport } from "./plan-callouts";
import styles from "./plan-map-badges.module.css";

const entryKey = (choice:BranchLabel) => choice.from + ">" + choice.to;
const shortTitle = (name:string,length:number) => {
  const title = name.replace(/^EX\.\s*/i,"");
  return title.length <= length ? title : title.slice(0, length-1)+"…";
};

function MapCallout({callout,plan,expanded,expand}:{
  callout:Callout; plan:PlanMap; expanded:string|null; expand:(from:string)=>void;
}) {
  const {choices,box,compact,rowHeight} = callout;
  const {width,height} = box;
  const selected = choices.find(choice => choice.selected) ?? choices[0];
  const required = choices.some(choice => choice.state === "required");
  const hint = required ? "Required" : choices.some(choice => choice.state === "recommended") ? "Suggested" : "";
  const from = selected.from;
  const open = expanded === from;
  const toggle = () => expand(from);
  if (compact) return <g transform={`translate(${box.x} ${box.y})`} data-plan-expand={from}
    className={styles.branch} data-state={selected.state} data-selected="true"
    role={plan.readOnly ? "img" : "button"} tabIndex={plan.readOnly ? undefined : 0}
    aria-label={`${selected.group}, ${selected.title}${plan.readOnly ? "" : ". Show map choices"}`}
    aria-expanded={plan.readOnly ? undefined : open}
    onClick={plan.readOnly ? undefined : toggle} onKeyDown={event => {
      if (!plan.readOnly && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); toggle(); }
    }}>
    <rect className={styles.pill} width={width} height={height} rx={10} stroke="currentColor"/>
    <text className={styles.heading} x={10} y={16}>{selected.group}</text>
    <text x={10} y={height-10} fontWeight={650} fontSize={12} fill="currentColor">{shortTitle(selected.title,width>80 ? 9 : 6)}</text>
    {!plan.readOnly && <ChevronDown x={width-22} y={height/2-8} width={16} height={16} strokeWidth={2}/>}
    {hint && (required ? <LockKeyhole x={width-32} y={6} width={10} height={10}/> : <Star x={width-32} y={6} width={10} height={10}/>)}
  </g>;
  return <g transform={`translate(${box.x} ${box.y})`} data-plan-group={from} role="group" aria-label={selected.group}>
    <rect className={styles.card} width={width} height={height} rx={11}/>
    <text className={styles.heading} x={11} y={16}>{selected.group}</text>
    {hint && <text className={styles.hint} x={width-10} y={16} textAnchor="end">{hint}</text>}
    {choices.map((choice,index) => {
      const locked = choice.state === "locked";
      const Icon = locked ? LockKeyhole : choice.selected ? Check : choice.state === "recommended" ? Star : null;
      const key = entryKey(choice);
      const choose = () => plan.onEdge(choice.from,choice.to);
      return <g key={key} className={styles.branch} data-plan-branch={key}
        transform={`translate(5 ${24+index*rowHeight})`}
        data-selected={choice.selected} data-state={choice.state}
        role={plan.readOnly ? "img" : "button"} tabIndex={plan.readOnly ? undefined : 0}
        aria-label={choice.description} aria-pressed={plan.readOnly ? undefined : choice.selected}
        aria-disabled={!plan.readOnly && locked || undefined} onClick={plan.readOnly ? undefined : choose}
        onKeyDown={event => {
          if (!plan.readOnly && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault(); event.stopPropagation(); choose();
          }
        }}>
        <title>{choice.description}</title>
        <rect className={styles.pill} width={width-10} height={rowHeight-4} rx={7} stroke="currentColor"/>
        <text x={9} y={20.5} fontWeight={650} fontSize={11.5} fill="currentColor">{shortTitle(choice.title,choice.portraits.length ? 13 : 17)}</text>
        {choice.portraits.map((image,index) => <image key={index} href={image} x={width-33-(choice.portraits.length-index)*21} y={6}
          width={20} height={20} preserveAspectRatio="xMidYMid meet" opacity={locked ? .55 : 1}/>)}
        {Icon && <Icon aria-hidden="true" x={width-29} y={9} width={14} height={14} strokeWidth={2.5}/>}
      </g>;
    })}
  </g>;
}

/** A phone tap expands only the touched fork, directly over the map. The
 * original choice does not change until a second, explicit branch tap. */
export function MapForkOptions({plan,expanded,close}:{
  plan:PlanMap; expanded:string; close:()=>void;
}) {
  const tray = useRef<HTMLDivElement>(null);
  const [lockedReason,setLockedReason] = useState<string|null>(null);
  const choices = plan.branches.filter(choice => choice.from===expanded);
  useEffect(() => {
    const opener = document.activeElement;
    tray.current?.focus({preventScroll:true});
    return () => {
      if (opener instanceof SVGElement && opener.isConnected) opener.focus({preventScroll:true});
    };
  },[expanded]);
  if (!choices.length || plan.readOnly) return null;
  return <div ref={tray} tabIndex={-1} className={styles.tray} role="group" data-plan-options={expanded}
    aria-label={choices[0].group} onKeyDown={event => {
      if (event.key === "Escape") {event.stopPropagation(); event.preventDefault(); close();}
    }}>
    <div><strong>{choices[0].group}</strong><span>Choose a branch</span>
      <button type="button" aria-label="Close map choices" onClick={close}><X size={17}/></button></div>
    <div className={styles.trayChoices}>
      {choices.map(choice => <button key={choice.to} data-plan-branch={entryKey(choice)} type="button"
        data-state={choice.state} aria-label={choice.description} aria-pressed={choice.selected}
        aria-disabled={choice.state === "locked"} onClick={() => {
          plan.onEdge(choice.from,choice.to);
          if (choice.state === "locked") setLockedReason(choice.lockedReason ?? "This branch is unavailable for the current route.");
          else close();
        }}>
        <span>
          {choice.state === "locked" ? <LockKeyhole size={13}/> : choice.selected ? <Check size={14}/> : null}
          {choice.portraits[0] && <Image src={choice.portraits[0]} alt="" width={24} height={24} unoptimized/>}
          {shortTitle(choice.title,20)}
        </span>
        {choice.state !== "open" && <small>{choice.state}</small>}
      </button>)}
    </div>
    {lockedReason && <p role="status" className={styles.reason}>{lockedReason}</p>}
  </div>;
}

export function PlanMapBadges({ map, plan, board, scale, markers, spawnRegions, labels, viewport, fitting, expanded, expand }: {
  map: QuestMap; plan: PlanMap; board: CalloutBoard; scale: number; markers: QuestMapLabelObstacles;
  spawnRegions?: QuestSpawnRegionLayer; labels: QuestMapLabelBox[];
  viewport:CalloutViewport; fitting:boolean; expanded:string|null; expand:(from:string)=>void;
}) {
  const badges = planCallouts(plan.branches,board,scale,markers,labels,viewport,fitting);
  const fights = [
    ...map.encounters.map(e => ({ id: e.id, coordinate: e.coordinate })),
    ...(spawnRegions?.regions ?? []).map(region => ({ id: region.id, coordinate: region.anchor })),
  ];
  return <g transform={`scale(${1 / scale})`} data-plan-badges="">
    {badges.map(({anchor,box,choices}) => {
      const focus = expanded === choices[0].from;
      const x = Math.max(box.x,Math.min(box.x+box.width,anchor.x));
      const y = Math.max(box.y,Math.min(box.y+box.height,anchor.y));
      return <g key={choices[0].from} pointerEvents="none" aria-hidden="true">
        <path d={`M${anchor.x},${anchor.y} L${x},${y}`} fill="none" stroke="#041320" strokeWidth={3} opacity={.75}/>
        <path d={`M${anchor.x},${anchor.y} L${x},${y}`} fill="none" stroke="#8bd9f1"
          strokeDasharray={focus ? undefined : "3 4"} strokeWidth={focus ? 2 : 1.15}/>
        <circle cx={anchor.x} cy={anchor.y} r={focus ? 11 : 5} fill="none" stroke="#91edff" strokeWidth={focus ? 2 : 1.2}/>
      </g>;
    })}
    {badges.map(callout => <MapCallout key={callout.choices[0].from} callout={callout} plan={plan}
      expanded={expanded} expand={expand}/>)}
    {fights.map(({ id, coordinate }) => {
      const end = plan.finish === id;
      const picked = plan.encounters.has(id) && plan.assigned.has(id);
      if (!end && !picked) return null;
      const [x, y] = board.point(coordinate);
      const offset = (markers.radii.get(coordinateKey(coordinate)) ?? 33) * scale * .58;
      const Icon = end ? Flag : Check;
      return <g key={id} pointerEvents="none" data-planned-fight={id}
        transform={`translate(${x * scale + offset} ${y * scale + offset})`} aria-hidden="true">
        <circle r="8" fill={end ? "#fbcc78" : "#62edc9"} stroke="#062632" strokeWidth="1.5"/>
        <Icon x="-5.5" y="-5.5" width="11" height="11" color="#04292c" strokeWidth="3"/>
      </g>;
    })}
  </g>;
}
