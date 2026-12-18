import { coordinateKey, type Coordinate } from "@cerebro/core/domain/game-quests";

type MapEdge = { from: Coordinate; to: Coordinate; portal: boolean };
type Segment = {
  key: string;
  from: string;
  to: string;
  start: Coordinate;
  end: Coordinate;
  portal: boolean;
  d: string;
  lane: string;
};

type Lane = { segments: Segment[]; path: string };

export const pathHitWidth = 44;

/** Some captures record one destination in both links and portals. The
 * route graph treats that pair as one step. Its straight chord can cover
 * an unrelated selectable branch, so keep the portal geometry in Plan. */
export function planBoardEdges(edges: readonly MapEdge[]): MapEdge[] {
  const unique = new Map<string, MapEdge>();
  for (const edge of edges) {
    const key = `${coordinateKey(edge.from)}>${coordinateKey(edge.to)}`;
    if (edge.portal || !unique.has(key)) unique.set(key,edge);
  }
  return [...unique.values()];
}

export function portalPath([ax,ay]:Coordinate, [bx,by]:Coordinate) {
  return `M${ax},${ay} Q${(ax+bx)/2+(by-ay)*.12},${(ay+by)/2-(bx-ax)*.12} ${bx},${by}`;
}

/** Keep the tapped step for fight focus, but highlight the whole continuous
 * stretch between junctions, including its last segment into a merge. */
export function buildPathTargets(edges: readonly MapEdge[], point: (c: Coordinate) => Coordinate, finish?: string | null) {
  const incoming = new Map<string, number>();
  const outgoing = new Map<string, Segment | null>();
  const segments = edges.map(({from,to,portal}): Segment => {
    const start = point(from), end = point(to);
    const a = coordinateKey(from), b = coordinateKey(to);
    const d = portal ? portalPath(start,end) : `M${start} L${end}`;
    const segment = { key: `${a}>${b}`, from:a, to:b, start, end, portal, d, lane:"" };
    incoming.set(b,(incoming.get(b) ?? 0)+1);
    outgoing.set(a, outgoing.has(a) ? null : segment);
    return segment;
  });
  const lanes = new Map<string,Lane>();
  const continuation = (id:string) => id !== finish && incoming.get(id) === 1 ? outgoing.get(id) : null;
  function trace(first:Segment) {
    if (first.lane) return;
    const steps:Segment[] = [];
    let current: Segment | null | undefined = first;
    while (current && !current.lane) {
      current.lane = first.key;
      steps.push(current);
      current = continuation(current.to);
    }
    lanes.set(first.key, {segments:steps, path:steps.map(s => s.d).join(" ")});
  }
  for (const step of segments) if (!continuation(step.from)) trace(step);
  // A self-contained cycle has no natural first junction.
  for (const step of segments) trace(step);
  return { segments, lanes };
}

function distanceSquared(segment:Segment, x:number, y:number, scale:number) {
  const [ax,ay] = segment.start, [bx,by] = segment.end;
  const dx = bx-ax, dy = by-ay;
  // The rendered quadratic bends by 6% of the chord at the midpoint.
  // Subdividing N ways reduces that deviation by N². Stay below 1/8 CSS px.
  const steps = segment.portal ? Math.max(1,Math.ceil(Math.sqrt(.06 * Math.hypot(dx,dy) * scale * 8))) : 1;
  let px = ax, py = ay, best = Infinity;
  for (let i=1;i<=steps;i++) {
    const t = i/steps, bend = segment.portal ? .24*t*(1-t) : 0;
    const qx = ax+dx*t+dy*bend, qy = ay+dy*t-dx*bend;
    const vx = qx-px, vy = qy-py;
    const u = Math.max(0,Math.min(1,((x-px)*vx+(y-py)*vy)/(vx*vx+vy*vy || 1)));
    best = Math.min(best,(x-px-u*vx)**2+(y-py-u*vy)**2);
    px = qx;
    py = qy;
  }
  return best;
}

/** Transparent touch strokes overlap at fit. Resolve against visible lines
 * instead of SVG paint order, and avoid guessing at a genuine crossing. */
export function nearestPath(segments:readonly Segment[], x:number, y:number, scale:number) {
  if (!Number.isFinite(scale) || scale <= 0) return null;
  let first: Segment | undefined;
  let best = Infinity, other = Infinity;
  const radius = pathHitWidth/2/scale;
  for (const segment of segments) {
    const [ax,ay] = segment.start, [bx,by] = segment.end;
    const marginX = radius + (segment.portal ? .06*Math.abs(by-ay) : 0);
    const marginY = radius + (segment.portal ? .06*Math.abs(bx-ax) : 0);
    if (x < Math.min(ax,bx)-marginX || x > Math.max(ax,bx)+marginX ||
        y < Math.min(ay,by)-marginY || y > Math.max(ay,by)+marginY) continue;
    const distance = distanceSquared(segment,x,y,scale);
    if (distance > radius*radius) continue;
    if (distance < best) {
      if (first?.lane !== segment.lane) other = best;
      first = segment;
      best = distance;
    } else if (first?.lane !== segment.lane) other = Math.min(other,distance);
  }
  if (!first) return null;
  if ((Math.sqrt(other)-Math.sqrt(best))*scale < .75) return "ambiguous";
  return first;
}
