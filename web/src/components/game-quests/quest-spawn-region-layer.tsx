"use client";
import { useMemo, useState, type ReactNode } from "react";
import type { Coordinate, QuestMap } from "@cerebro/core/domain/game-quests";
import type { QuestSpawnRegionLayer } from "@cerebro/core/domain/game-quests/spawn-regions";
import { regionCorridors, type RegionLabelBox } from "./quest-spawn-region-presentation";
import styles from "./quest-board.module.css";
import { QuestMapNameplate } from "./quest-map-nameplate";
import { PORTRAIT_RADIUS as portraitRadius } from "./quest-map-marker-layout";

type RegionProps={map:QuestMap;layer:QuestSpawnRegionLayer;point:(c:Coordinate)=>Coordinate;selected?:string;hovered?:string;pathIndex:number;highlightRoute?:boolean;plannedIds?:ReadonlySet<string>};
export function QuestSpawnRegionAreas({map,layer,point,selected,hovered,pathIndex,highlightRoute=true,plannedIds}:RegionProps){
  const corridors=useMemo(()=>new Map(layer.regions.map(region=>[region.id,regionCorridors(map,region)])),[map,layer]);
  return <g aria-hidden="true" pointerEvents="none">{layer.regions.map(region=>{
    const active=selected===region.id||hovered===region.id,route=!highlightRoute||(plannedIds?.has(region.id)??region.pathIndices.includes(pathIndex));
    return <g key={region.id} data-region-highlight={region.id} data-region-active={active} className={styles.regionArea} opacity={active?1:route?.55:.25}>
      {(corridors.get(region.id)??[]).map(([from,to],index)=>{const a=point(from),b=point(to);return <line key={index} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#50d8bf" strokeWidth={active?17:10} strokeOpacity={active?.25:.17} strokeLinecap="round"/>;})}
      {region.coordinates.map(c=>{const [x,y]=point(c);return <circle key={c.join(',')} data-region-tile={region.id} cx={x} cy={y} r={active?11:7} fill="#63e3ca" fillOpacity={active?.22:.12} stroke="#72e8d0" strokeWidth={active?1.8:.7} strokeOpacity={active?.9:.35}/>;})}
    </g>;
  })}</g>;
}

export function QuestSpawnRegionMarkers({layer,point,selected,hovered,pathIndex,highlightRoute=true,plannedIds,onChoose,onHover,uid,labels,labelScale=1,featureBadge,featureLabel,markerScale=1}:RegionProps&{
  onChoose:(id:string)=>void;onHover:(id:string|null)=>void;uid:string;labels:Map<string,RegionLabelBox>;labelScale?:number;
  featureBadge?:(coordinate:Coordinate,x:number,y:number,selected:boolean,active:boolean)=>ReactNode;
  featureLabel?:(coordinate:Coordinate)=>string|undefined;
  markerScale?:number;
}){
  const [failed,setFailed]=useState<Set<string>>(new Set());
  return <g>{layer.regions.map((region,index)=>{
    const [x,y]=point(region.anchor),active=!highlightRoute||(plannedIds?.has(region.id)??region.pathIndices.includes(pathIndex)),isSelected=selected===region.id,label=isSelected||hovered===region.id?labels.get(region.id):undefined;
    const locationFeatureLabel=featureLabel?.(region.anchor);
    return <g key={region.id} role="button" tabIndex={0} aria-pressed={isSelected}
      aria-label={`${region.defender.name}, encounter region, ${region.coordinates.length} possible map ${region.coordinates.length===1?'position':'positions'}, ${region.defender.rarity} stars${locationFeatureLabel?`, ${locationFeatureLabel}`:""}`}
      data-spawn-region={region.id} data-coordinate={region.anchor.join(',')} data-marker-scale={markerScale} className={styles.regionMarker}
      onClick={()=>onChoose(region.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();onChoose(region.id);}}}
      onMouseEnter={()=>onHover(region.id)} onMouseLeave={()=>onHover(null)} onFocus={()=>onHover(region.id)} onBlur={()=>onHover(null)}>
      <title>{`${region.defender.name} · Encounter region · Exact trigger tile varies`}</title>
      <defs><clipPath id={`${uid}-region-${index}`}><circle cx={x} cy={y} r={portraitRadius}/></clipPath></defs>
      <g data-map-marker-visual transform={`translate(${x} ${y}) scale(${markerScale}) translate(${-x} ${-y})`}>
      {isSelected&&<circle cx={x} cy={y} r="35" fill="none" stroke="#e0fff8" strokeWidth="2"/>}
      <circle cx={x} cy={y+2} r="29" fill="#020b13" opacity=".9"/>
      <circle cx={x} cy={y} r="28" fill="#102a2d" stroke="#70e2c9" strokeWidth={isSelected?2.5:1.8} strokeDasharray="4 3" opacity={active||isSelected?1:.7}/>
      <circle cx={x} cy={y} r={portraitRadius + 1} fill="#10302e" stroke="#369b8b"/>
      <g aria-hidden="true"><circle cx={x} cy={y-5} r="7" fill="#84b7ad"/><path d={`M${x-12} ${y+14}q0-14 12-14t12 14`} fill="#537e77"/></g>
      {!failed.has(region.id)&&<image data-region-portrait={region.defender.gameId} href={region.defender.imageUrl} x={x-portraitRadius} y={y-portraitRadius} width={portraitRadius*2} height={portraitRadius*2} clipPath={`url(#${uid}-region-${index})`} opacity={active||isSelected?1:.8} onError={()=>setFailed(current=>new Set([...current,region.id]))}/>}
      <rect x={x-17} y={y+20} width="34" height="16" rx="5" fill="#092820" stroke="#64c9b2"/>
      <text x={x} y={y+31} textAnchor="middle" fill="#baf8e8" fontSize="10" fontWeight="600">{region.defender.rarity}★ ∼</text>
      {featureBadge?.(region.anchor,x,y,isSelected,active)}
      </g>
      {label&&<QuestMapNameplate box={label} name={region.defender.name} selected={isSelected} accent="#70e2c9" unit={labelScale}/>}
    </g>;
  })}</g>;
}
