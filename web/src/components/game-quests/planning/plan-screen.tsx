"use client";

import { useRef, type RefObject } from "react";
import { ChevronRight, Flag, Info, LockKeyhole, MousePointer2, Star } from "lucide-react";
import { coordinateKey } from "@cerebro/core/domain/game-quests";
import { QuestBoard } from "../quest-board";
import { FightPanel } from "./fight-panel";
import { describePlanMap } from "./plan-map";
import { Portrait } from "./plan-ui";
import { RunHeader } from "./run-controls";
import { useRunPlanner, type Planner } from "./use-run-planner";
import type { PlanScreenProps, TowerScene } from "./scene";
import s from "./plan.module.css";

function RouteSummary({ planner }: { planner:Planner }) {
  const { route, source, guide, readOnly } = planner;
  const labels = route.sections.flatMap(section => {
    if (section.kind === "shared") return section.encounters.length ? [{text:section.label, shared:section.label.startsWith("Shared ")}] : [];
    return section.options.filter(option => option.selected).map(option => ({text:option.label,shared:false}));
  });
  const gates = route.gates.length ? [`Gates · ${route.gates.join(", ")}`] : [];
  const swaps = route.swapNodes.length ? [`Champion swaps · ${route.swapNodes.length}`] : [];
  const notices = [...new Set([...source.notices, ...gates, ...swaps])];
  const unknown = guide.championRequirement && !guide.championRequirement.resolved;
  const required = Object.keys(guide.rules.required ?? {}).length > 0;
  const suggested = !readOnly && guide.recommendations.length > 0;
  const alternative = route.sections.some(section => section.kind === "choice" &&
    section.options.some(option => !option.locked && !option.selected));
  return <section className={s.routeSummary} aria-label="Current route">
    <div className={s.ribbon} aria-live="polite">
      <strong>{route.encounters.length} {route.encounters.length === 1 ? "fight" : "fights"}</strong>
      {labels.length > 1 && labels.map((label, index) => <span key={index} data-shared={label.shared}>
        <ChevronRight size={12}/>{label.text}
      </span>)}
    </div>
    {alternative && !readOnly && <span className={s.hint}><MousePointer2 size={13}/>Tap a path or fight to change your route</span>}
    {(required || suggested) && <div className={s.routeLegend}>
      {required && <span><LockKeyhole size={12}/>Pink dashes mark blocked paths</span>}
      {suggested && guide.recommendations.map(option => {
        const active = Object.entries(option.choices).every(([from,to]) => route.choices[from] === to);
        return <button key={option.slug} type="button" className={s.smallAction}
          disabled={!planner.canEdit || active} onClick={() => planner.recommend(option.choices)}>
          <Star size={13}/>{active ? "Suggested" : "Use suggestion"} · {option.title}
        </button>;
      })}
    </div>}
    {(notices.length > 0 || unknown) && <details className={s.routeNotes}>
      <summary><Info size={14}/>{unknown ? "Check entry rules" : "Route notes"}{notices.length > 0 && ` · ${notices.length}`}</summary>
      {unknown && <p>Some champion restrictions can’t be verified here. Check your team against the in-game rules.</p>}
      {notices.map(note => <p key={note}>{note}</p>)}
    </details>}
  </section>;
}

function FloorTrack({ scene, planner }: { scene:TowerScene; planner:Planner }) {
  const { route, focused, selections, showFight } = planner;
  const defenders = new Map(route.encounters.map(fight => [fight.floorNumber,fight]));
  return <section className={`${s.floors} ph-no-capture ph-mask`} aria-label="Floors">
    <h2>Floor order</h2>
    <div className={s.floorList}>
      {scene.floors.map(floor => {
        const fight = defenders.get(floor.floorNumber);
        const pick = fight && selections[fight.id]?.counter;
        const counter = pick ? planner.champions.find(c => c.id === pick.championId) : undefined;
        return <button key={floor.floorNumber} type="button" disabled={!fight}
          aria-pressed={!!fight && focused === fight} onClick={() => fight && showFight(fight.id)}>
          <span>Floor {floor.floorNumber}</span>
          <Portrait entry={fight} size={44}/>
          <strong>{fight?.name ?? "No recorded defender"}</strong>
          {counter && <span><Portrait entry={counter} size={28}/>{counter.name}</span>}
        </button>;
      })}
    </div>
  </section>;
}

function centerLocation(ref:RefObject<HTMLDivElement | null>, node:string) {
  const viewport = ref.current;
  const item = [...viewport?.querySelectorAll("[data-coordinate]") ?? []]
    .find(element => element.getAttribute("data-coordinate") === node);
  if (!viewport || !item) return;
  const bounds = viewport.getBoundingClientRect(), target = item.getBoundingClientRect();
  const animate = typeof window.matchMedia === "function" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  viewport.scrollBy?.({
    left: target.left + target.width/2 - bounds.left - bounds.width/2,
    top: target.top + target.height/2 - bounds.top - bounds.height/2,
    behavior:animate ? "smooth" : "instant",
  });
}

export function PlanScreen(props:PlanScreenProps) {
  const { scene, source } = props;
  const planner = useRunPlanner(props);
  const { focused, inspected, route, guide, selections, readOnly, target } = planner;
  const viewportRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  const picked = new Set(route.encounters.filter(fight => selections[fight.id]?.counter).map(fight => fight.id));
  const mapPlan = scene.kind === "quest" ? describePlanMap(scene.map, route, guide.rules, picked,
    (from, to) => target({from,to}), readOnly, planner.explainLocked) : undefined;
  const inspector = <FightPanel scene={scene} planner={planner} panelRef={panelRef} focusMap={node => centerLocation(viewportRef,node)}/>;
  const selected = inspected ?? focused?.nodeId ?? source.start;
  const selectedRegion = !inspected && focused?.kind === "region" ? focused.id : undefined;
  return <div className={s.workspace} data-plan-screen={source.ref.kind} data-read-only={readOnly}>
    <RunHeader planner={planner} onViewGuide={() => {
      const section = panelRef.current?.querySelector<HTMLElement>("[data-guide-selector]");
      section?.focus({preventScroll:true});
      section?.scrollIntoView?.({block:"start"});
    }}/>
    <RouteSummary planner={planner}/>
    {scene.kind === "quest" ?
      <QuestBoard className={s.layout} mapClassName={s.mapPanel} map={scene.map} portraits={scene.portraits}
        selected={selected} pathIndex={route.pathIndex ?? scene.map.paths[0]?.index ?? 0}
        plan={mapPlan} viewportRef={viewportRef} artwork={scene.artwork} featureLocations={scene.features}
        onChoose={coordinate => target({node:coordinateKey(coordinate)})} spawnRegions={scene.regions}
        selectedRegion={selectedRegion} onChooseRegion={encounterId => target({encounterId})}
        inspector={inspector}/> :
      <div className={s.layout}><FloorTrack scene={scene} planner={planner}/>{inspector}</div>}
    {guide.rules.endEncounterId && <p className={s.end}><Flag size={14}/>Planning to {route.encounters.at(-1)?.name}</p>}
  </div>;
}
