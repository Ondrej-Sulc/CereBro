"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  ArrowLeft, ArrowUpRight, Check, ChevronLeft, ChevronRight, Flag, Minus, Plus, Star, Users, X,
} from "lucide-react";
import { SimpleMarkdown } from "@/components/ui/simple-markdown";
import { ReviveOrbIcon } from "@/components/planning/encounter-card/revive-control";
import { RUN_REVIVES_MAX, type RunChampion, type RunPick } from "@/lib/explorer-quest-runs/types";
import type { RouteEncounter } from "@/lib/explorer-planning/route-types";
import { NodeReader } from "./node-reader";
import { championLabel, Portrait, restrictionLabels } from "./plan-ui";
import { RosterPicker, type PickKind } from "./roster-picker";
import { emptySelection } from "./run-draft";
import type { PlanScreenProps } from "./scene";
import type { Planner } from "./use-run-planner";
import s from "./plan.module.css";

type Chooser = (kind:PickKind) => void;
type Props = {
  planner:Planner;
  scene:PlanScreenProps["scene"];
  focusMap:(node:string)=>void;
  panelRef: RefObject<HTMLElement | null>;
};
type Champions = Map<number,RunChampion>;

function RequiredTeam({ planner, champions }: { planner:Planner; champions:Champions }) {
  const { guide, route, draft } = planner;
  const required = guide.requiredTeam;
  if (!required) return null;
  const selected = new Set<string>();
  const count = (id:number, stars?:number | null) => {
    const gameId = champions.get(id)?.gameId;
    if (gameId && stars === required.stars) selected.add(gameId);
  };
  for (const fight of route.encounters) {
    const picks = draft.selections[fight.id];
    for (const pick of [picks?.counter, picks?.prefight]) if (pick) count(pick.championId,pick.stars);
  }
  for (const id of draft.synergyChampionIds) count(id,draft.synergyStars[id]);
  const assigned = required.members.filter(member => selected.has(member.gameId));
  return <details className={s.requiredTeam}>
    <summary>Required {required.stars}★ team · {assigned.length} / {required.members.length}</summary>
    <ul>{required.members.map(member => <li key={member.gameId} data-assigned={selected.has(member.gameId)}>
      {selected.has(member.gameId) && <Check size={13}/>}{member.name}
    </li>)}</ul>
    {assigned.length < required.members.length && !planner.readOnly && <p>You can save this draft before the team is complete.</p>}
  </details>;
}

function Team({ planner, champions, choose, show }: {
  planner:Planner; champions:Champions; choose:Chooser; show:(fight:RouteEncounter)=>void;
}) {
  const { team, limit, draft, route, canEdit, tooMany, readOnly } = planner;
  return <section className={s.team} aria-label="Team on this route">
    <div className={s.teamHeader}>
      <h2><Users size={15}/>Team <span>{team.size}{Number.isFinite(limit) && ` / ${limit}`}</span></h2>
      {!readOnly && <button className={s.smallAction} type="button" disabled={!canEdit} onClick={() => choose("synergy")}><Plus size={14}/>Synergy</button>}
    </div>
    <div className={s.teamMembers}>
      {[...team].map(id => {
        const champion = champions.get(id);
        const fight = route.encounters.find(e => {
          const picks = draft.selections[e.id];
          return picks?.counter?.championId === id || picks?.prefight?.championId === id;
        });
        const synergy = draft.synergyChampionIds.includes(id);
        const title = championLabel(champion);
        return <div key={id} className={s.teamSlot} title={title}>
          {fight ? <button type="button" aria-label={`Show first fight for ${title}`} onClick={() => show(fight)}>
            <Portrait entry={champion} size={40}/></button>
            : <span aria-label={title}><Portrait entry={champion} size={40}/></span>}
          {synergy && !readOnly && <button className={s.removeSynergy} aria-label={`Remove ${title} from synergies`} type="button"
            disabled={!canEdit} onClick={() => planner.removeSynergy(id)}><X size={12}/></button>}
        </div>;
      })}
      {Number.isFinite(limit) && Array.from({length:Math.max(0, Math.min(7,limit) - team.size)}, (_,index) =>
        <span key={index} className={s.teamEmpty} aria-hidden="true">{team.size+index+1}</span>)}
      {!team.size && !Number.isFinite(limit) && <span className={s.subtle}>No champions assigned</span>}
    </div>
    {draft.guide.unlimitedSwaps ? <p className={s.subtle}>Unlimited swaps · One fight per champion rarity. A pre-fight must use the same copy as its counter.</p>
      : planner.source.teamLimit == null && planner.source.simultaneousTeamLimit != null &&
      <p className={s.subtle}>{planner.source.simultaneousTeamLimit} at a time · {planner.source.swapCoverage === "captured" ? "Swaps available" : "Swap locations unverified"}</p>}
    <RequiredTeam planner={planner} champions={champions}/>
    {planner.conflict && <p className={s.warning} role="alert">{planner.conflict}</p>}
    {tooMany && <p className={s.warning} role="alert">This route uses {team.size} champions. Remove {team.size - limit} before saving.</p>}
  </section>;
}

function PickSlot({ role, selected, planner, champion, choose }: {
  role: "counter"|"prefight"; selected:RunPick|null; planner:Planner; champion?:RunChampion; choose:Chooser;
}) {
  const { readOnly, canEdit, focused, updateFight } = planner;
  if (!focused) return null;
  const name = role === "counter" ? "Counter" : "Pre-fight";
  const label = selected ? championLabel(champion) : readOnly ? "Not assigned" : role === "counter" ? "Choose counter" : "Add pre-fight";
  const copy = selected && champion?.owned.find(entry => entry.stars === selected.stars);
  const contents = <>
    {selected ? <Portrait entry={champion} size={33}/> : !readOnly ? <Plus size={16}/> : null}
    <span>
      {selected && <small>{name}{selected.stars ? ` · ${selected.stars}★` : ""}
        {!readOnly && selected.stars && (copy ? ` R${copy.rank}` : " · Manual")}</small>}
      <strong>{label}</strong>
    </span>
  </>;
  return <div className={s.pick} data-kind={role} data-filled={!!selected}>
    {readOnly ? <div>{contents}</div> : <>
      <button type="button" disabled={!canEdit} onClick={() => choose(role)} aria-label={selected ? `Change ${name.toLowerCase()} · ${label}` : label}>{contents}</button>
      {selected && <button type="button" className={s.clear} disabled={!canEdit} title={`Remove ${name.toLowerCase()}`}
        aria-label={`Remove ${name.toLowerCase()}`} onClick={() => updateFight(focused.id,{[role]:null})}><X size={15}/></button>}
    </>}
  </div>;
}

function FightGuide({ planner, champions, choose }: { planner:Planner; champions:Champions; choose:Chooser }) {
  const { guide, focused, readOnly } = planner;
  const entry = focused && guide.encounters[focused.id];
  if (!entry) return null;
  const suggested = entry.counterIds.map(id => champions.get(id)).filter((item):item is RunChampion => !!item);
  const tags = entry.recommendedTags?.filter(tag => tag.trim()) ?? [];
  const advice = tags.length ? <div className={s.suggestedTags}>
    <h3>Suggested tags <span>Optional</span></h3>
    <ul role="list" aria-label="Optional suggested tags">
      {tags.map((tag,index) => <li key={index}>{tag}</li>)}
    </ul>
  </div> : null;
  if (!entry.headline && !entry.tips && !entry.videos.length && !suggested.length) return advice;
  return <details className={s.details}>
    <summary><Star size={13}/>Tips & counters{suggested.length > 0 && ` · ${suggested.length}`}</summary>
    {entry.headline && <strong>{entry.headline}</strong>}
    {entry.tips && <SimpleMarkdown content={entry.tips} className={s.description}/>}
    {advice}
    {suggested.length > 0 && <div className={s.guidance}>
      {suggested.map(champion => <span key={champion.id}><Portrait entry={champion} size={24}/>{champion.name}</span>)}
      {!readOnly && <button type="button" className={s.smallAction} onClick={() => choose("counter")}>Choose a counter</button>}
    </div>}
    {entry.videos.map((video, i) => <a key={video.url} href={video.url} target="_blank" rel="noopener noreferrer"
      className={s.videoLink}>Video guide {i + 1}<ArrowUpRight size={14}/></a>)}
  </details>;
}

function CurrentFight({ planner, champions, scene, focusMap, choose, show }: Omit<Props,"panelRef"> & {
  champions:Champions; choose:Chooser; show:(fight:RouteEncounter)=>void;
}) {
  const { focused, selections, route, guide, canEdit, readOnly, updateFight, closeInspection, inspected } = planner;
  if (inspected) return <div className={s.location}>
    <button className={s.smallAction} type="button" onClick={closeInspection}><ArrowLeft size={14}/>Back to fights</button>
    <NodeReader planner={planner} scene={scene} focusMap={focusMap}/>
  </div>;
  if (!focused) return <p className={s.empty}>This route has no recorded fights. You can still save the route.</p>;
  const index = route.encounters.indexOf(focused);
  const {counter, prefight, revivesUsed} = selections[focused.id] ?? emptySelection;
  const previous = route.encounters[index-1], next = route.encounters[index+1];
  const requirements = restrictionLabels(guide.encounters[focused.id]?.restrictions);
  const stopsHere = guide.rules.endEncounterId === focused.id;
  return <section className={s.focused} data-focused-fight={focused.id}>
    <div className={s.fightNav}>
      <span>{focused.kind === "floor" ? `Floor ${focused.floorNumber}` : `Fight ${index+1} of ${route.encounters.length}`}</span>
      {stopsHere ? <small><Flag size={12}/>Finish</small> : focused.boss && <small>Boss</small>}
      <button type="button" aria-label="Previous fight" disabled={!previous} onClick={() => show(previous)}><ChevronLeft size={18}/></button>
      <button type="button" aria-label="Next fight" disabled={!next} onClick={() => show(next)}><ChevronRight size={18}/></button>
    </div>
    <div className={s.defender}>
      <Portrait entry={focused} size={46}/>
      <div>
        <h2>{focused.name}</h2>
        <small>{focused.rarity && `${focused.rarity}★`}{focused.kind === "region" && " · Encounter region"}</small>
      </div>
    </div>
    {requirements.length > 0 && <p className={s.rules}>{requirements.join(" · ")}</p>}
    <div className={s.pickSlots}>
      <PickSlot role="counter" selected={counter} champion={counter ? champions.get(counter.championId) : undefined}
        planner={planner} choose={choose}/>
      {(guide.allowPrefights || prefight) && (!readOnly || prefight) &&
        <PickSlot role="prefight" selected={prefight} champion={prefight ? champions.get(prefight.championId) : undefined}
          planner={planner} choose={choose}/>}
    </div>
    <FightGuide planner={planner} champions={champions} choose={choose}/>
    <NodeReader planner={planner} scene={scene} focusMap={focusMap} fight={focused}/>
    {(!readOnly || revivesUsed > 0) && <div className={s.revives}>
      <ReviveOrbIcon className={s.reviveIcon}/>Revives
      {!readOnly && <button type="button" aria-label="Remove one revive" disabled={!canEdit || revivesUsed <= 0}
        onClick={() => updateFight(focused.id,{revivesUsed:revivesUsed-1})}><Minus size={13}/></button>}
      <strong>{revivesUsed}</strong>
      {!readOnly && <button type="button" aria-label="Add one revive" disabled={!canEdit || revivesUsed >= RUN_REVIVES_MAX}
        onClick={() => updateFight(focused.id,{revivesUsed:revivesUsed+1})}><Plus size={13}/></button>}
    </div>}
  </section>;
}

export function FightPanel({ planner, scene, focusMap, panelRef }: Props) {
  const [dialog, choose] = useState<PickKind | null>(null);
  const { focused, selections, route, champions, inspected, canEdit, notice } = planner;
  const byId = useMemo(() => new Map(champions.map(champion => [champion.id,champion])), [champions]);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (panelRef.current) panelRef.current.scrollTop = 0;
  }, [panelRef, focused?.id, inspected, notice]);
  function show(fight:RouteEncounter) {
    planner.showFight(fight.id); focusMap(fight.nodeId);
    if (panelRef.current && panelRef.current.scrollHeight <= panelRef.current.clientHeight &&
        top.current && top.current.getBoundingClientRect().top < 0) top.current.scrollIntoView?.({ block:"start" });
  }
  const picked = route.encounters.filter(fight => selections[fight.id]?.counter).length;
  const revives = route.encounters.reduce((count, fight) => count + (selections[fight.id]?.revivesUsed ?? 0),0);
  return <aside ref={panelRef} className={`${s.panel} ph-no-capture ph-mask`} aria-label="Fight assignments">
    <div ref={top} className={s.top}>
      <Team planner={planner} champions={byId} choose={choose} show={show}/>
      {notice && !notice.recover && <p className={notice.kind === "error" ? s.warning : s.notice} role={notice.kind === "error" ? "alert" : "status"}>{notice.text}</p>}
      <CurrentFight key={inspected ?? focused?.id} planner={planner} champions={byId}
        scene={scene} focusMap={focusMap} choose={choose} show={show}/>
    </div>
    {route.encounters.length > 0 && <div className={s.order}>
      <div className={s.listTitle}><h2>Fight order</h2><span>{picked} / {route.encounters.length} picked</span>
        {revives > 0 && <span>{revives} revives</span>}</div>
      <ol>
        {route.encounters.map((fight,i) => {
          const pick = selections[fight.id]?.counter;
          const champion = pick ? byId.get(pick.championId) : undefined;
          return <li key={fight.id}>
            <button type="button" data-fight-id={fight.id} aria-current={fight === focused && !inspected ? "step" : undefined}
              onClick={() => show(fight)}>
              <span className={s.orderNumber}>{fight.floorNumber ?? i + 1}</span>
              <Portrait entry={fight} size={32}/>
              <span className={s.opponents}><strong>{fight.name}</strong>
                {pick && <small>{championLabel(champion)}{pick.stars && ` · ${pick.stars}★`}</small>}</span>
              {pick ? <><Check size={14}/><Portrait entry={champion} size={30}/></> : <ChevronRight size={15}/>}
            </button>
          </li>;
        })}
      </ol>
    </div>}
    {dialog && canEdit && <RosterPicker planner={planner} kind={dialog} close={() => choose(null)}/>}
  </aside>;
}
