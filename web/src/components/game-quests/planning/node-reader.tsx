"use client";

import { coordinateKey, type Coordinate } from "@cerebro/core/domain/game-quests";
import { questPositionLabel } from "@cerebro/core/domain/game-quests/navigation";
import { TowerModifiers } from "@/components/game-towers/tower-floors";
import { QuestMapFeatureDetails } from "../quest-map-features";
import { QuestModifierGroups } from "../quest-modifier-groups";
import { QuestPortalDetails } from "../quest-portal-details";
import { QuestSpawnRegionInspector } from "../quest-spawn-region-inspector";
import type { RouteEncounter } from "@/lib/explorer-planning/route-types";
import type { PlanScreenProps } from "./scene";
import type { Planner } from "./use-run-planner";
import s from "./plan.module.css";

type Props = {
  planner:Planner;
  scene:PlanScreenProps["scene"];
  focusMap:(node:string)=>void;
};

/** Inspecting an application source must not silently change the run. Selecting
 * a portal destination is an intentional request for that exact directed edge. */
export function NodeReader({ planner, scene, focusMap, fight }: Props & {fight?:RouteEncounter}) {
  const { source, inspected, inspect, target, readOnly } = planner;
  if (scene.kind === "tower") {
    const floor = scene.floors.find(item => item.floorNumber === fight?.floorNumber);
    if (!floor) return null;
    const modifiers = [...scene.blockModifiers, ...floor.modifiers];
    return modifiers.length ? <details className={s.details}>
      <summary>Floor and block nodes · {modifiers.length}</summary>
      <TowerModifiers modifiers={modifiers}/>
    </details> : null;
  }

  const map = scene.map;
  const node = inspected ?? fight?.nodeId;
  const tile = map.tiles.find(item => coordinateKey(item.coordinate) === node);
  if (!node || !tile) return null;
  const details = scene.features.find(item => coordinateKey(item.coordinate) === node);
  const positionLabel = (coordinate:Coordinate) => questPositionLabel(map, coordinate);
  const shareUrl = `${source.explorerHref}?node=${encodeURIComponent(node)}`;
  const inspectTile = (c:Coordinate) => {const target = coordinateKey(c); inspect(target); focusMap(target);};
  const travel = (c:Coordinate) => {
    const to = coordinateKey(c);
    if (readOnly) inspect(to);
    else target({from:node,to});
    focusMap(to);
  };
  if (fight?.kind === "region") {
    const region = scene.regions?.regions.find(r => r.id === fight.id);
    return region ? <details className={s.details}>
      <summary>Encounter region · {region.coordinates.length} possible locations</summary>
      <QuestSpawnRegionInspector map={map} region={region} shareUrl={fight.href} inspectTile={() => inspectTile(region.anchor)}/>
    </details> : null;
  }

  const native = map.encounters.find(item => item.id === fight?.id);
  const preview = source.nodes[node]?.encounterIds.map(id => source.encounters.find(e => e.id === id)?.name).filter(Boolean);
  return <>
    {inspected && <h3 className={s.locationName}>{preview?.join(" · ") || positionLabel(tile.coordinate)}</h3>}
    {native && <p className={s.build}>Rank {native.rank} · Level {native.level} · Sig {native.signature}
      {native.ascension > 0 && ` · Ascended ${native.ascension}`}{map.adaptive && " · Adaptive build"}</p>}
    {native && native.candidates.length > 1 && <p className={s.subtle}>Possible defenders · {native.candidates.map(item => item.name).join(", ")}</p>}
    {details && <QuestMapFeatureDetails location={details}/>}
    <QuestPortalDetails tile={tile} choose={travel} positionLabel={positionLabel}/>
    {tile.applications.length > 0 && <details className={s.details} open={inspected ? true : undefined}>
      <summary>Node modifiers · {tile.applications.length}</summary>
      <QuestModifierGroups key={node} showHeading={false} applications={tile.applications} questId={map.questId} sourceHash={map.sourceHash}
        shareUrl={shareUrl} choose={inspectTile} positionLabel={positionLabel}/>
    </details>}
    {inspected && !details && !tile.portals.length && !tile.applications.length && !preview?.length &&
      <p className={s.subtle}>No defender or node modifiers recorded here.</p>}
  </>;
}
