"use client";

import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import {
  ArrowLeft, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Flag, Minus, Plus, Users, X,
} from "lucide-react";
import { ReviveOrbIcon } from "@/components/planning/encounter-card/revive-control";
import { RUN_REVIVES_MAX, type RunChampion, type RunPick } from "@/lib/explorer-quest-runs/types";
import type { RouteEncounter } from "@/lib/explorer-planning/route-types";
import { hasSingleUseCounters, isEpochRoute } from "@/lib/explorer-planning/route-eligibility";
import { wheelFightRequirement } from "@/lib/explorer-planning/wheel-rules";
import { NodeReader } from "./node-reader";
import { championLabel, Portrait, restrictionLabels } from "./plan-ui";
import { RosterPicker } from "./roster-picker";
import { CounterChoices } from "./counter-choices";
import { CopyOptions } from "./champion-grid";
import { FightGuide, GuideSelector } from "./fight-guide";
import { pickCandidates, teamSlots, type FightRole, type PickKind } from "./pick-candidates";
import { TeamAssignments, type ShowAssignment, type TeamMember } from "./team-assignments";
import { emptySelection } from "./run-draft";
import type { PlanScreenProps } from "./scene";
import type { Planner } from "./use-run-planner";
import s from "./plan.module.css";
import c from "./counter-choices.module.css";

type Picker = PickKind | "roster";
type Chooser = (kind:Picker) => void;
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
  planner:Planner; champions:Champions; choose:Chooser; show:ShowAssignment;
}) {
  const [review,setReview] = useState<string | null>(null);
  const { limit, draft, canEdit, readOnly } = planner;
  const heading = useRef<HTMLHeadingElement>(null);
  const removing = useRef(false);
  function removeSynergy(id:number) {
    removing.current = true;
    planner.removeSynergy(id);
    setReview(null);
  }
  // A synergy-only portrait and the review button can both disappear.
  useEffect(() => {
    if (!removing.current) return;
    removing.current = false;
    heading.current?.focus({preventScroll:true});
  }, [draft.synergyChampionIds]);
  const byCopy = isEpochRoute(planner.source);
  const team = teamSlots(draft,byCopy);
  const excess = team.size - limit;
  const members:TeamMember[] = [...team].map(([key,slot]) => {
    const champion = champions.get(slot.pick.championId);
    const stars = slot.pick.stars ? `${slot.pick.stars} stars` : "rarity unknown";
    return {...slot,key,champion,title:championLabel(champion)+(byCopy ? ", "+stars : "")};
  });
  const soloRule = hasSingleUseCounters(planner.source)
    ? "Solo fights · One use per champion and star level." : "One champion per fight.";
  if (planner.solo && !team.size && !draft.guide.requiredTeam && !planner.conflict) {
    return <section className={c.soloRule} aria-label="Team on this route">{soloRule}</section>;
  }
  return <section className={s.team} aria-label="Team on this route">
    <div className={s.teamHeader}>
      <h2 ref={heading} tabIndex={-1}><Users size={15}/>Team <span>{team.size}{Number.isFinite(limit) && ` / ${limit}`}</span></h2>
      {!readOnly && !planner.solo &&
        <button className={s.smallAction} type="button" disabled={!canEdit} onClick={() => choose("synergy")}><Plus size={14}/>Synergy</button>}
    </div>
    <div className={s.teamMembers}>
      {members.map(({key,pick,synergy,champion,title}) =>
        <div key={key} className={s.teamSlot} title={title}>
          <button type="button" aria-haspopup="dialog" aria-label={`View assignments for ${title}`} onClick={() => setReview(key)}>
            <Portrait entry={champion} size={40}/>
            {byCopy && <span className={c.teamStars} aria-hidden="true">{pick.stars ?? "?"}★</span>}
          </button>
          {synergy && !readOnly && <button className={s.removeSynergy} aria-label={`Remove ${title} from synergies`} type="button"
            disabled={!canEdit} onClick={() => removeSynergy(pick.championId)}><X size={12}/></button>}
        </div>)}
      {Number.isFinite(limit) && Array.from({length:Math.max(0, Math.min(7,limit) - team.size)}, (_,index) =>
        <span key={index} className={s.teamEmpty} aria-hidden="true">{team.size+index+1}</span>)}
      {!team.size && !Number.isFinite(limit) && <span className={s.subtle}>No champions assigned</span>}
    </div>
    {planner.solo ? <p className={s.subtle}>{soloRule}</p>
      : draft.guide.unlimitedSwaps ? <p className={s.subtle}>Unlimited swaps · One fight per champion rarity. A pre-fight must use the same copy as its counter.</p>
      : planner.source.teamLimit == null && planner.source.simultaneousTeamLimit != null &&
      <p className={s.subtle}>{planner.source.simultaneousTeamLimit} at a time · {planner.source.swapCoverage === "captured" ? "Swaps available" : "Swap locations unverified"}</p>}
    <RequiredTeam planner={planner} champions={champions}/>
    {(planner.conflict || excess > 0) && <div className={`${s.warning} ${s.overLimit}`}>
      <div role="alert">
        {planner.conflict && <p>{planner.conflict}</p>}
        {excess > 0 && <p>{byCopy || readOnly
          ? `This route uses ${team.size} team slots. The limit is ${limit}.`
          : `This route uses ${team.size} champions. Remove ${excess} before saving.`}</p>}
      </div>
      {excess > 0 && <button type="button" className={s.smallAction} aria-label="Review team" aria-haspopup="dialog"
        onClick={() => setReview("all")}>Review team<ChevronRight size={14} aria-hidden="true"/></button>}
    </div>}
    {review && <TeamAssignments members={review === "all" ? members : members.filter(member => member.key === review)}
      removeSynergy={readOnly ? undefined : removeSynergy} canEdit={canEdit}
      byCopy={byCopy} show={show} close={() => setReview(null)}/>}
  </section>;
}

function PickSlot({ role, selected, planner, champion, choose, trigger, onRemove, rarityOpen, setRarityOpen }: {
  role: "counter"|"prefight"; selected:RunPick|null; planner:Planner; champion?:RunChampion; choose:Chooser;
  trigger?:RefObject<HTMLButtonElement | null>; onRemove?:()=>void;
  rarityOpen?:boolean; setRarityOpen?:(open:boolean)=>void;
}) {
  const { readOnly, canEdit, focused, updateFight } = planner;
  const rarityTrigger = useRef<HTMLButtonElement>(null);
  const rarityId = useId();
  if (!focused) return null;
  const name = role === "counter" ? "Counter" : "Pre-fight";
  const label = selected ? championLabel(champion) : readOnly ? "Not assigned" : "Add pre-fight";
  const copy = selected && champion?.owned.find(entry => entry.stars === selected.stars);
  const needsCounter = role === "prefight" && planner.solo && !planner.selections[focused.id]?.counter;
  // Keep old picks visible and removable. The optional guide never invalidates a saved copy.
  const candidate = !readOnly && selected && champion
    ? pickCandidates([champion],planner.draft,role,planner.limit,planner.advice,{route:planner}).candidates[0] : null;
  const issue = candidate?.copies.find(entry => entry.stars === selected?.stars)?.error;
  function closeRarity() {
    setRarityOpen?.(false);
    rarityTrigger.current?.focus({preventScroll:true});
  }
  const contents = <>
    {selected ? <Portrait entry={champion} size={33}/> : !readOnly ? <Plus size={16}/> : null}
    <span>
      {selected && <small>{name}{selected.stars && <span className={c.slotStars}> · {selected.stars}★
        {!readOnly && (copy ? ` R${copy.rank}` : " · Manual")}</span>}</small>}
      <strong>{label}</strong>
    </span>
  </>;
  return <>
    <div className={s.pick} data-kind={role} data-filled={!!selected} tabIndex={-1}
      role="group" aria-label={`${name} · ${label}`}>
      {readOnly ? <div>{contents}</div> : <>
        {candidate && setRarityOpen ? <>
          <button type="button" ref={rarityTrigger} disabled={!canEdit} aria-label={`Change rarity · ${label}`}
            aria-expanded={rarityOpen} aria-controls={rarityOpen ? rarityId : undefined}
            onClick={() => setRarityOpen(!rarityOpen)} onKeyDown={event => {
              if (rarityOpen && event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                closeRarity();
              }
            }}>
            {contents}<ChevronDown size={15}/>
          </button>
          <button className={c.change} ref={trigger} type="button" disabled={!canEdit}
            aria-label={`Change counter · ${label}`} onClick={() => choose(role)}>Change</button>
        </> : <button ref={trigger} type="button" disabled={!canEdit || needsCounter} title={needsCounter ? "Choose a counter first" : undefined}
          onClick={() => choose(role)} aria-label={selected ? `Change ${name.toLowerCase()} · ${label}` : label}>
          {contents}
          {selected && <span className={c.change}>Change</span>}
        </button>}
        {selected && <button type="button" className={s.clear} disabled={!canEdit} title={`Remove ${name.toLowerCase()}`}
          aria-label={`Remove ${name.toLowerCase()}`} onClick={() => {
            onRemove?.();
            updateFight(focused.id,{[role]:null});
          }}><X size={15}/></button>}
      </>}
    </div>
    {issue && <p className={s.warning} role="alert">{name} no longer eligible. {issue} Change or remove this pick.</p>}
    {candidate && rarityOpen && <div id={rarityId}>
      <CopyOptions row={candidate} picked={selected} planner={planner} kind={role} close={closeRarity}/>
    </div>}
  </>;
}

function CurrentFight({ planner, champions, scene, focusMap, choose, show, counterPicker }: Omit<Props,"panelRef"> & {
  champions:Champions; choose:Chooser; show:(fight:RouteEncounter)=>void; counterPicker:boolean;
}) {
  const { focused, selections, route, guide, canEdit, readOnly, updateFight, closeInspection, inspected } = planner;
  const {counter, prefight, revivesUsed} = (focused && selections[focused.id]) ?? emptySelection;
  const counterTrigger = useRef<HTMLButtonElement>(null);
  const [preview,setPreview] = useState<number | "assigned" | null>(null);
  const restore = useRef(false);
  // Browse and Change replace one another. Keep inline portrait picks in place.
  useEffect(() => {
    if (counterPicker) restore.current = true;
    else if (restore.current) {
      restore.current = false;
      counterTrigger.current?.focus({preventScroll:true});
    }
  },[counterPicker,counter]);
  if (inspected) return <div className={s.location}>
    <button className={s.smallAction} type="button" onClick={closeInspection}><ArrowLeft size={14}/>Back to fights</button>
    <NodeReader planner={planner} scene={scene} focusMap={focusMap}/>
  </div>;
  if (!focused) return <p className={s.empty}>This route has no recorded fights. You can still save the route.</p>;
  const index = route.encounters.indexOf(focused);
  const showPrefight = !!prefight || (guide.allowPrefights && !readOnly && (!planner.solo || !!counter));
  const showRevives = !readOnly || revivesUsed > 0;
  function openPicker(kind:Picker) {
    setPreview(null);
    choose(kind);
  }
  const choosingCounter = !counter && !readOnly;
  const previous = route.encounters[index-1], next = route.encounters[index+1];
  const requirements = restrictionLabels(guide.encounters[focused.id]?.restrictions);
  const wheel = wheelFightRequirement(guide,focused.id);
  const stopsHere = guide.rules.endEncounterId === focused.id;
  return <section className={s.focused} data-focused-fight={focused.id} tabIndex={-1}>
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
    {wheel && <p className={s.rules}>{wheel}</p>}
    {requirements.length > 0 && <p className={s.rules}>{requirements.join(" · ")}</p>}
    <NodeReader planner={planner} scene={scene} focusMap={focusMap} fight={focused}/>
    <FightGuide key={"guide:"+(planner.advice?.key ?? guide.scopeKey)} planner={planner} champions={champions}/>
    {!choosingCounter && <div className={`${s.pickSlots} ${c.slots}`}>
      <PickSlot role="counter" selected={counter} champion={counter ? champions.get(counter.championId) : undefined}
        planner={planner} choose={openPicker} trigger={counterTrigger} onRemove={() => {restore.current = true;setPreview(null);}}
        rarityOpen={preview === "assigned"} setRarityOpen={open => setPreview(open ? "assigned" : null)}/>
    </div>}
    <CounterChoices key={planner.advice?.key ?? guide.scopeKey} planner={planner}
      preview={typeof preview === "number" ? preview : null} setPreview={setPreview}
      champions={champions} trigger={counterTrigger} browse={choosingCounter ? owned => openPicker(owned ? "roster" : "counter") : undefined}/>
    {(showPrefight || showRevives) && <section className={`${s.pickSlots} ${c.slots}`} aria-label="Additional preparation">
      {showPrefight && <PickSlot role="prefight" selected={prefight}
        champion={prefight ? champions.get(prefight.championId) : undefined} planner={planner} choose={openPicker}/>}
      {showRevives && <div className={s.revives}>
        <ReviveOrbIcon className={s.reviveIcon}/>Revives
        {!readOnly && <button type="button" aria-label="Remove one revive" disabled={!canEdit || revivesUsed <= 0}
          onClick={() => updateFight(focused.id,{revivesUsed:revivesUsed-1})}><Minus size={13}/></button>}
        <strong>{revivesUsed}</strong>
        {!readOnly && <button type="button" aria-label="Add one revive" disabled={!canEdit || revivesUsed >= RUN_REVIVES_MAX}
          onClick={() => updateFight(focused.id,{revivesUsed:revivesUsed+1})}><Plus size={13}/></button>}
      </div>}
    </section>}
  </section>;
}

export function FightPanel({ planner, scene, focusMap, panelRef }: Props) {
  const [dialog, choose] = useState<Picker | null>(null);
  const { focused, selections, route, champions, inspected, canEdit, notice } = planner;
  const byId = useMemo(() => new Map(champions.map(champion => [champion.id,champion])), [champions]);
  const top = useRef<HTMLDivElement>(null);
  const pendingRole = useRef<FightRole | null>(null);
  useEffect(() => {
    if (panelRef.current) panelRef.current.scrollTop = 0;
  }, [panelRef, focused?.id, inspected, notice]);
  // Run after the dialog restores focus and the panel resets its scroll.
  // showFight replaces the draft even when the fight is already selected.
  useEffect(() => {
    if (!pendingRole.current) return;
    const slot = panelRef.current?.querySelector<HTMLElement>(`[data-kind="${pendingRole.current}"]`);
    pendingRole.current = null;
    slot?.focus({preventScroll:true});
    slot?.scrollIntoView?.({block:"center"});
  }, [panelRef,planner.draft]);
  function show(fight:RouteEncounter, role?:FightRole) {
    pendingRole.current = role ?? null;
    planner.showFight(fight.id); focusMap(fight.nodeId);
    if (!role && panelRef.current && panelRef.current.scrollHeight <= panelRef.current.clientHeight &&
        top.current && top.current.getBoundingClientRect().top < 0) top.current.scrollIntoView?.({ block:"start" });
  }
  const picked = route.encounters.filter(fight => selections[fight.id]?.counter).length;
  const revives = route.encounters.reduce((count, fight) => count + (selections[fight.id]?.revivesUsed ?? 0),0);
  return <aside ref={panelRef} className={`${s.panel} ph-no-capture ph-mask`} aria-label="Fight assignments">
    <div ref={top} className={s.top}>
      <GuideSelector planner={planner}/>
      <Team planner={planner} champions={byId} choose={choose} show={show}/>
      {notice && !notice.recover && <p className={notice.kind === "error" ? s.warning : s.notice} role={notice.kind === "error" ? "alert" : "status"}>{notice.text}</p>}
      <CurrentFight key={inspected ?? focused?.id} planner={planner} champions={byId}
        counterPicker={dialog === "counter" || dialog === "roster"}
        scene={scene} focusMap={focusMap} choose={choose} show={show}/>
    </div>
    {route.encounters.length > 0 && <div className={s.order} data-fight-order tabIndex={-1}>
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
                {planner.guidance.has(fight.id) && <span className={s.guideMark}><BookOpen size={12}/>Guide</span>}
                {pick && <small>{championLabel(champion)}{pick.stars && ` · ${pick.stars}★`}</small>}</span>
              {pick ? <><Check size={14}/><Portrait entry={champion} size={30}/></> : <ChevronRight size={15}/>}
            </button>
          </li>;
        })}
      </ol>
    </div>}
    {dialog && canEdit && <RosterPicker planner={planner} kind={dialog === "roster" ? "counter" : dialog}
      ownedOnly={dialog === "roster"} close={() => choose(null)}/>}
  </aside>;
}
