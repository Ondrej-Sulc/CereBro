import type { Coordinate } from "@cerebro/core/domain/game-quests";
import type { QuestMapLabelBox, QuestMapLabelObstacles } from "@cerebro/core/domain/game-quests/board";
import type { BranchLabel } from "./plan-map";

export type CalloutBoard = {
  width:number; height:number;
  point:(coordinate:Coordinate) => Coordinate;
  edges:readonly {from:Coordinate; to:Coordinate; portal:boolean}[];
};
export type CalloutViewport = { width:number; height:number };
type Box = QuestMapLabelBox;
type Point = { x:number; y:number };
export type Callout = {
  choices:BranchLabel[];
  anchor:Point;
  box:Box;
  compact:boolean;
  rowHeight:number;
};

const overlaps = (a:Box,b:Box) =>
  a.x < b.x+b.width+4 && a.x+a.width+4 > b.x && a.y < b.y+b.height+4 && a.y+a.height+4 > b.y;

function obstacles(board:CalloutBoard,scale:number,markers:QuestMapLabelObstacles,labels:Box[]) {
  const occupied:Box[] = markers.obstacles.map(({x,y,radius}) => ({
    x:(x-radius)*scale, y:(y-radius)*scale, width:radius*2*scale, height:radius*2*scale,
  }));
  for (const label of labels) occupied.push({
    x:label.x*scale, y:label.y*scale, width:label.width*scale, height:label.height*scale,
  });
  // Cover connectors as well as portraits. Sample the same quadratic portal
  // curve as QuestMapPaths, rather than blocking its entire bounding box.
  for (const edge of board.edges) {
    const [x,y] = board.point(edge.from), [tx,ty] = board.point(edge.to);
    const dx = tx-x, dy = ty-y;
    const steps = Math.max(1,Math.min(96,Math.ceil(Math.hypot(dx,dy)*scale/18)));
    let lastX = x*scale, lastY = y*scale;
    for (let i=1;i<=steps;i++) {
      const t = i/steps, bend = edge.portal ? .24*t*(1-t) : 0;
      const nextX = (x+dx*t+dy*bend)*scale, nextY = (y+dy*t-dx*bend)*scale;
      occupied.push({x:Math.min(nextX,lastX)-2,y:Math.min(nextY,lastY)-2,
        width:Math.abs(nextX-lastX)+4,height:Math.abs(nextY-lastY)+4});
      lastX = nextX; lastY = nextY;
    }
  }
  return occupied;
}

function position(bounds:Box,occupied:Box[],center:Point,width:number,height:number) {
  if (bounds.width < width || bounds.height < height) return null;
  const maxX = bounds.x+bounds.width-width, maxY = bounds.y+bounds.height-height;
  const x = Math.max(bounds.x,Math.min(center.x-width/2,maxX));
  const y = Math.max(bounds.y,Math.min(center.y-height/2,maxY));
  // Search outward from the cluster, stopping before a label would be
  // separated from its own junction by a large part of the map.
  const step = 12;
  const probes = new Set<number>();
  const check = (dx:number,dy:number) => {
    const left = Math.max(bounds.x,Math.min(x+dx*step,maxX));
    const top = Math.max(bounds.y,Math.min(y+dy*step,maxY));
    const key = Math.round(top)*100000+Math.round(left);
    if (probes.has(key)) return null;
    probes.add(key);
    const box = {x:left,y:top,width,height};
    return occupied.some(obstacle => overlaps(box,obstacle)) ? null : box;
  };
  for (let radius=0;radius<=24;radius++) {
    for (let i=0;i<=radius;i++) {
      for (const sign of [-1,1]) {
        const slot = check(sign*i,-radius) ?? check(sign*i,radius) ??
          check(-radius,sign*i) ?? check(radius,sign*i);
        if (slot) return slot;
      }
    }
  }
  return null;
}

/** All positions are CSS pixels inside the actual map camera. A fitted map
 * may use its letterbox space. Zoomed maps keep badges in the scroll extent. */
export function planCallouts(
  branches:BranchLabel[], board:CalloutBoard, scale:number, markers:QuestMapLabelObstacles,
  labels:Box[], viewport:CalloutViewport, fitting:boolean,
) {
  if (!branches.length || scale <= 0) return [];
  const width = board.width*scale, height = board.height*scale;
  const measured = viewport.width > 1 && viewport.height > 1;
  const padX = fitting && measured ? Math.max(0,(viewport.width-width)/2) : 0;
  const padY = fitting && measured ? Math.max(0,(viewport.height-height)/2) : 0;
  const bounds = {x:10-padX,y:10-padY,width:width+padX*2-20,height:height+padY*2-20};
  const groups = new Map<string,BranchLabel[]>();
  for (const branch of branches) {
    if (!groups.has(branch.from)) groups.set(branch.from,[]);
    groups.get(branch.from)!.push(branch);
  }
  const compact = (measured && viewport.width < 600) || groups.size > 5;
  const occupied = obstacles(board,scale,markers,labels);
  const output:Callout[] = [];
  for (const choices of groups.values()) {
    const [jx,jy] = board.point(choices[0].junction);
    const anchor = {x:jx*scale,y:jy*scale};
    const center = { ...anchor };
    for (const choice of choices) {
      const [x,y] = board.point(choice.anchor);
      center.x += (x-jx)*scale/choices.length;
      center.y += (y-jy)*scale/choices.length;
    }
    const portraits = choices.some(choice => choice.portraits.length);
    const maxLength = Math.max(...choices.map(choice => choice.title.length));
    const normalWidth = Math.max(108,Math.min(208,Math.min(maxLength,17)*6.8+53+(portraits ? 66 : 0)));
    const rowHeight = 36;
    const normal = !compact && choices.length<=4
      ? position(bounds,occupied,center,normalWidth,29+choices.length*rowHeight) : null;
    const box = normal ?? position(bounds,occupied,center,97,46) ?? position(bounds,occupied,center,78,44);
    if (!box) continue;
    output.push({ choices, anchor, box, compact:!normal, rowHeight });
    occupied.unshift(box);
  }
  return output;
}
