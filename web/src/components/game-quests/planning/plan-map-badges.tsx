import { Check, Flag } from "lucide-react";
import { coordinateKey, type Coordinate, type QuestMap } from "@cerebro/core/domain/game-quests";
import type { QuestMapLabelObstacles } from "@cerebro/core/domain/game-quests/board";
import type { QuestSpawnRegionLayer } from "@cerebro/core/domain/game-quests/spawn-regions";
import type { PlanMap } from "./plan-map";

export function PlanMapBadges({ map, plan, board, scale, markers, spawnRegions }: {
  map: QuestMap; plan: PlanMap; board: { point: (c:Coordinate) => Coordinate };
  scale: number; markers: QuestMapLabelObstacles; spawnRegions?: QuestSpawnRegionLayer;
}) {
  const fights = [
    ...map.encounters.map(e => ({ id: e.id, coordinate: e.coordinate })),
    ...(spawnRegions?.regions ?? []).map(region => ({ id: region.id, coordinate: region.anchor })),
  ];
  return <g transform={`scale(${1 / scale})`} data-plan-badges="" pointerEvents="none">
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
