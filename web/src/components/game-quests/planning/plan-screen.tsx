"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { Check, ChevronRight, ListOrdered } from "lucide-react";
import { coordinateKey } from "@cerebro/core/domain/game-quests";
import { QuestBoard } from "../quest-board";
import { FightPanel } from "./fight-panel";
import { describePlanMap } from "./plan-map";
import { Portrait } from "./plan-ui";
import { RunHeader, SaveRunButton } from "./run-controls";
import { useRunPlanner, type Planner } from "./use-run-planner";
import type { PlanScreenProps, TowerScene } from "./scene";
import s from "./plan.module.css";

function FightCount({ count }: { count:number }) {
  return <span className={s.fightCount} aria-live="polite">
    {count} {count === 1 ? "fight" : "fights"}
  </span>;
}

function FloorTrack({ scene, planner }: { scene:TowerScene; planner:Planner }) {
  const { route, focused, selections, showFight } = planner;
  const defenders = new Map(route.encounters.map(fight => [fight.floorNumber,fight]));
  return <section className={`${s.floors} ph-no-capture ph-mask`} aria-label="Floors">
    <h2>Floor order <FightCount count={route.encounters.length}/></h2>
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

function jumpTo(target:HTMLElement | null | undefined) {
  target?.focus({preventScroll:true});
  target?.scrollIntoView?.({block:"start"});
}

function PlanProgress({ planner, picked, panelRef, viewportRef }: {
  planner:Planner;
  picked:ReadonlySet<string>;
  panelRef:RefObject<HTMLElement | null>;
  viewportRef:RefObject<HTMLDivElement | null>;
}) {
  const { route:{encounters}, focused, draft } = planner;
  const current = focused ? encounters.indexOf(focused) : -1;
  const next = encounters.find((fight,index) => index > current && !picked.has(fight.id))
    ?? encounters.find(fight => !picked.has(fight.id));
  const pendingJump = useRef(false);

  // Wait for the new fight to replace the old fight or node inspector.
  // The draft changes even when the current fight is the only one left.
  useLayoutEffect(() => {
    if (!pendingJump.current) return;
    pendingJump.current = false;
    jumpTo(panelRef.current?.querySelector<HTMLElement>("[data-focused-fight]"));
  }, [draft,panelRef]);

  return <div className={`${s.progress} ph-no-capture ph-mask`} role="group" aria-label="Run progress">
    <button type="button" className={s.progressCount} onClick={() => jumpTo(panelRef.current?.querySelector<HTMLElement>("[data-fight-order]"))}
      aria-label={`${picked.size}/${encounters.length} picked, show fight order`}>
      <ListOrdered size={16} aria-hidden="true"/>
      <span>{picked.size}/{encounters.length} picked</span>
    </button>
    {next ? <button type="button" className={s.secondary} data-next-unassigned disabled={planner.busy} onClick={() => {
      pendingJump.current = true;
      planner.showFight(next.id);
      centerLocation(viewportRef,next.nodeId);
    }}>Next unassigned<ChevronRight size={16} aria-hidden="true"/></button>
      : <span className={s.complete} role="status"><Check size={16}/>All picked</span>}
    <SaveRunButton planner={planner} compact/>
  </div>;
}

export function PlanScreen(props:PlanScreenProps) {
  const { scene, source } = props;
  const planner = useRunPlanner(props);
  const { focused, inspected, route, guide, selections, readOnly, target } = planner;
  const viewportRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  const picked = new Set(route.encounters.filter(fight => selections[fight.id]?.counter).map(fight => fight.id));
  const resumeOnMount = useRef(planner.resumeRun && !!focused && !picked.has(focused.id));
  useEffect(() => {
    if (!resumeOnMount.current) return;
    // Let the panel reset its scroll and the board fit the full map first.
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      resumeOnMount.current = false;
      jumpTo(panelRef.current?.querySelector<HTMLElement>("[data-focused-fight]"));
    });
    return () => { active = false; };
  }, []);

  const mapPlan = scene.kind === "quest" ? describePlanMap(scene.map, route, guide.rules, picked,
    (from, to) => target({from,to}), readOnly, planner.explainLocked) : undefined;
  const inspector = <FightPanel scene={scene} planner={planner} panelRef={panelRef} focusMap={node => centerLocation(viewportRef,node)}/>;
  const selected = inspected ?? focused?.nodeId ?? source.start;
  const selectedRegion = !inspected && focused?.kind === "region" ? focused.id : undefined;
  return <div className={s.workspace} data-plan-screen={source.ref.kind} data-read-only={readOnly}>
    <RunHeader planner={planner} onViewGuide={() => {
      jumpTo(panelRef.current?.querySelector<HTMLElement>("[data-guide-selector]"));
    }}/>
    {scene.kind === "quest" ?
      <QuestBoard className={s.layout} mapClassName={s.mapPanel} map={scene.map} portraits={scene.portraits}
        selected={selected} pathIndex={route.pathIndex ?? scene.map.paths[0]?.index ?? 0}
        routeControl={<FightCount count={route.encounters.length}/>}
        plan={mapPlan} viewportRef={viewportRef} artwork={scene.artwork} featureLocations={scene.features}
        onChoose={coordinate => target({node:coordinateKey(coordinate)})} spawnRegions={scene.regions}
        selectedRegion={selectedRegion} onChooseRegion={encounterId => target({encounterId})}
        inspector={inspector}/> :
      <div className={s.layout}><FloorTrack scene={scene} planner={planner}/>{inspector}</div>}
    {!readOnly && route.encounters.length > 0 &&
      <PlanProgress planner={planner} picked={picked} panelRef={panelRef} viewportRef={viewportRef}/>}
  </div>;
}
