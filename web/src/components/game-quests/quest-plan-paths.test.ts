import { describe, expect, it } from "vitest";
import type { Coordinate } from "@cerebro/core/domain/game-quests";
import { buildPathTargets, nearestPath } from "./planning/plan-path-geometry";

const point = (coordinate: Coordinate) => coordinate;
const lanes = [
  {from:[0,0],to:[100,0],portal:false},
  {from:[0,20],to:[100,20],portal:false},
] satisfies {from:Coordinate; to:Coordinate; portal:boolean}[];

describe("direct map path hits", () => {
  it.each([0.24, 0.41, 1, 2.5])("chooses the closest path independently of paint order at zoom %f", scale => {
    for (const list of [lanes, [...lanes].reverse()]) {
      const {segments} = buildPathTargets(list,point);
      expect(nearestPath(segments,50,1,scale)).toMatchObject({key:"0,0>100,0"});
      expect(nearestPath(segments,50,19,scale)).toMatchObject({key:"0,20>100,20"});
      expect(nearestPath(segments,50,10,scale)).toBe(scale > 2.2 ? null : "ambiguous");
      expect(nearestPath(segments,50,-20/scale,scale)).toMatchObject({key:"0,0>100,0"});
      expect(nearestPath(segments,50,-24/scale,scale)).toBeNull();
    }
  });

  it("uses the rendered portal bend, including its direction, and rejects an exact crossing", () => {
    const {segments} = buildPathTargets([
      {from:[0,0],to:[1000,0],portal:true},
      {from:[1000,0],to:[0,0],portal:true},
      {from:[0,0],to:[1000,0],portal:false},
      {from:[500,-100],to:[500,100],portal:false},
    ],point);
    expect(nearestPath(segments,250,-45,.25)).toMatchObject({key:"0,0>1000,0",portal:true});
    expect(nearestPath(segments,250,45,.25)).toMatchObject({key:"1000,0>0,0",portal:true});
    expect(nearestPath(segments,250,0,.25)).toMatchObject({key:"0,0>1000,0",portal:false});
    expect(nearestPath(segments,500,-60,1)).toBe("ambiguous");
    expect(nearestPath(segments,500,0,1)).toBe("ambiguous");
  });

  it("treats a whole lane as one choice but keeps the specific downstream step for the fight focus", () => {
    const {segments,lanes} = buildPathTargets([
      {from:[20,20],to:[30,20],portal:false},
      {from:[40,30],to:[60,30],portal:false},
      {from:[20,20],to:[40,30],portal:true},
      {from:[30,20],to:[40,30],portal:false},
    ],point);
    expect(lanes.get("20,20>30,20")!.segments.map(s => s.key)).toEqual(["20,20>30,20","30,20>40,30"]);
    expect(nearestPath(segments,30,20,1)).toMatchObject({key:"20,20>30,20"});
    expect(nearestPath(segments,35,25,1)).toMatchObject({key:"30,20>40,30"});
    expect(nearestPath(segments,20,20,1)).toBe("ambiguous");
  });
});
