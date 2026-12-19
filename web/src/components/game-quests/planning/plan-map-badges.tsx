import { Check, Flag } from "lucide-react";
import type { Coordinate, QuestMap } from "@cerebro/core/domain/game-quests";
import type { QuestSpawnRegionLayer } from "@cerebro/core/domain/game-quests/spawn-regions";
import { questMapCornerBadge } from "../quest-map-marker-layout";
import type { PlanMap } from "./plan-map";

export function PlanMapBadges({ map, plan, board, scale, markers, spawnRegions }: {
  map: QuestMap; plan: PlanMap; board: { point: (c:Coordinate) => Coordinate };
  scale: number; markers: { portraitScale: number; portraitReach: number }; spawnRegions?: QuestSpawnRegionLayer;
}) {
  const fights = [
    ...map.encounters.map(e => ({ id: e.id, coordinate: e.coordinate })),
    ...(spawnRegions?.regions ?? []).map(region => ({ id: region.id, coordinate: region.anchor })),
  ];
  const unit = scale * markers.portraitScale;
  const badge = questMapCornerBadge(1 / unit, markers.portraitReach);
  const iconScale = Math.min(1, badge.radius * unit / 8);
  // Keep the flag/check clear of the star count at the bottom of the portrait.
  const offset = badge.distance * unit;
  return <g transform={`scale(${1 / scale})`} data-plan-badges="" pointerEvents="none">
    {fights.map(({ id, coordinate }) => {
      const end = plan.finish === id;
      const picked = plan.encounters.has(id) && plan.assigned.has(id);
      if (!end && !picked) return null;
      const [x, y] = board.point(coordinate);
      const Icon = end ? Flag : Check;
      return <g key={id} pointerEvents="none" data-planned-fight={id}
        transform={`translate(${x * scale + offset * .9} ${y * scale + offset * .43}) scale(${iconScale})`} aria-hidden="true">
        <circle r="8" fill={end ? "#fbcc78" : "#62edc9"} stroke="#062632" strokeWidth="1.5"/>
        <Icon x="-6" y="-6" width="12" height="12" color="#04292c" strokeWidth={iconScale < .8 ? 4 : 3}/>
      </g>;
    })}
  </g>;
}
