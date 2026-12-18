import { useMemo, useState, type MouseEvent } from "react";
import type { Coordinate } from "@cerebro/core/domain/game-quests";
import type { PlanMap } from "./plan-map";
import { buildPathTargets, nearestPath, pathHitWidth } from "./plan-path-geometry";
import styles from "../quest-map-paths.module.css";

type Props = {
  edges: readonly { from: Coordinate; to: Coordinate; portal: boolean }[];
  point: (c: Coordinate) => Coordinate;
  plan: PlanMap;
};

export function PlanPathTargets({edges,point,plan}:Props) {
  const { segments, lanes } = useMemo(() => buildPathTargets(edges,point,plan.finishNode),[edges,point,plan.finishNode]);
  const [hover,setHover] = useState<string | null>(null);
  const stroke = hover ? lanes.get(hover)?.path : null;
  const hits = useMemo(() => segments.map((segment,i) =>
    <path key={i} data-plan-edge={segment.key} data-step={i} d={segment.d}
      vectorEffect="non-scaling-stroke" strokeWidth={pathHitWidth} pointerEvents="stroke"/>
  ),[segments]);

  function hit(event: MouseEvent<SVGGElement>) {
    // Assistive/programmatic activation can address a specific SVG step
    // without pointer coordinates. Real taps always use the current camera.
    if (event.type === "click" && event.detail === 0 && !event.clientX && !event.clientY) {
      return segments[Number((event.target as SVGElement).dataset.step)];
    }
    const camera = event.currentTarget.getScreenCTM();
    if (!camera) return null;
    // getScreenCTM can return an SVGMatrix without DOMMatrix.transformPoint.
    // Invert the six shared coefficients, including the camera's pan offset.
    const {a,b,c,d,e,f} = camera;
    const determinant = a*d-b*c;
    if (!Number.isFinite(determinant) || determinant === 0) return null;
    const dx = event.clientX-e, dy = event.clientY-f;
    const x = (d*dx-c*dy)/determinant, y = (a*dy-b*dx)/determinant;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return nearestPath(segments,x,y,Math.hypot(a,b));
  }

  return <g fill="none" strokeLinecap="round" data-plan-paths="" role="group" aria-label="Map paths">
    <g className={styles.planEdge} aria-hidden="true" stroke="transparent"
      onPointerMove={event => {
        if (event.pointerType === "touch" || event.buttons) return;
        const segment = hit(event);
        setHover(segment && segment !== "ambiguous" ? segment.lane : null);
      }}
      onPointerLeave={() => setHover(null)}
      onPointerDown={() => setHover(null)}
      onClick={event => {
        const segment = hit(event);
        if (!segment) return;
        if (segment === "ambiguous") { plan.onAmbiguous(); return; }
        const first = lanes.get(segment.lane)!.segments[0];
        const target = plan.availableEdges.has(first.key) ? segment : first;
        plan.onEdge(target.from,target.to);
      }}>
      {hits}
    </g>
    {hover && stroke && <path d={stroke} className={styles.pathHover} aria-hidden="true" pointerEvents="none"
      vectorEffect="non-scaling-stroke" data-locked={!plan.availableEdges.has(hover)}/>}
    {/* One focus stop per decision on this walk, not one per transit dot.
        Keyboard focus outlines the same stretch while taps use the nearest line. */}
    {plan.branches.map(branch => {
      const key = `${branch.from}>${branch.to}`;
      const lane = lanes.get(key);
      if (!lane) return null;
      const choose = () => plan.onEdge(branch.from,branch.to);
      return <path key={key} d={lane.path} className={styles.pathChoice} data-plan-path={key}
        vectorEffect="non-scaling-stroke" pointerEvents="none" data-locked={branch.state === "locked"}
        role="button" tabIndex={0} aria-label={branch.description}
        aria-disabled={branch.state === "locked" || undefined} aria-pressed={branch.selected}
        onClick={choose} onKeyDown={event => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) choose();
        }}/>;
    })}
  </g>;
}
