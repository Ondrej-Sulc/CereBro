import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CapturedTowerBlock } from "@cerebro/core/domain/game-quests/tower-data";
import { findQuest, loadQuestMap } from "../../../../src/data/game-quests";
import { projectQuestSource, projectTowerSource } from "@/lib/explorer-planning/graph";
import { basePlanGuide } from "@/lib/explorer-planning/guide-rules";
import type { PlanGuide } from "@/lib/explorer-planning/guide-types";
import type { PlanSource } from "@/lib/explorer-planning/route-types";
import type { ExplorerRun } from "@/lib/explorer-quest-runs/types";
import { describePlanMap } from "./planning/plan-map";
import { buildPathTargets, nearestPath } from "./planning/plan-path-geometry";
import { regionBoardGeometry } from "./quest-spawn-region-presentation";
import { resolveRoute } from "@/lib/explorer-planning/route";
import {
  addressedGuide, changeFight, planHref, progressOf, resumeGuestDrafts, routeThrough,
  signInWithDraft, startDraft, type Draft,
} from "./planning/run-draft";

let source:PlanSource;
let guides:PlanGuide[];
let base:Draft, preset:Draft;
const storage = new Map<string,string>();
const store = {
  setItem:(key:string,value:string) => {storage.set(key,value);},
  getItem:(key:string) => storage.get(key) ?? null,
  removeItem:(key:string) => {storage.delete(key);},
};
beforeAll(async () => {
  const id = "me_necropolis_quest";
  source = projectQuestSource(findQuest(id)!, (await loadQuestMap(id))!);
  const a = basePlanGuide(source);
  const b = {...a, slug:"sample", scopeKey:"preset:sample", title:"Preset"};
  const c = {...b, scopeKey:"objective:published", title:"Authored"};
  guides = [a,b,c];
  const initial = startDraft(source,a,[],{path:"2"});
  const changed = changeFight(initial,initial.focus!,{counter:{championId:24,stars:6},revivesUsed:3});
  base = routeThrough(source,changed,{from:"27,26",to:"28,27"});
  preset = {...startDraft(source,b,[],{path:"4"}), dirty:true, title:"Version B", synergyChampionIds:[16], synergyStars:{"16":7}};
});
beforeEach(() => {
  storage.clear();
  vi.stubGlobal("window",{crypto:{randomUUID}});
  vi.stubGlobal("sessionStorage",store);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function prepare() {
  const others = new Map([["base",base],["objective:published",startDraft(source,guides[2],[])]]);
  const {callbackUrl,loginUrl} = signInWithDraft(source,preset,others);
  const url = new URL(callbackUrl,"https://localhost");
  return {callbackUrl,loginUrl,url,nonce:url.searchParams.get("resume")!};
}

describe("guest drafts", () => {
  it("restores every dirty scope on either successful sign-in or Back after cancellation, without leaking private edits in the URL", () => {
    const {callbackUrl,loginUrl,url,nonce} = prepare();
    expect(new URL(loginUrl,url).searchParams.get("callbackUrl")).toBe(callbackUrl);
    expect(url.searchParams.get("objective")).toBe("preset:sample");
    expect(url.searchParams.get("fight")).toBe(preset.focus);
    expect(callbackUrl).not.toContain("championId");
    expect(callbackUrl).not.toContain("Version");
    const result = resumeGuestDrafts(source,guides,preset.guide.scopeKey,nonce);
    expect(progressOf(result.draft)).toEqual(progressOf(preset));
    expect(result.draft.title).toBe("Version B");
    expect(result.draft.focus).toBe(preset.focus);
    expect(result.draft.dirty).toBe(true);
    expect([...result.others.keys()]).toEqual(["base"]);
    expect(progressOf(result.others.get("base")!)).toEqual(progressOf(base));
    expect(result.others.get("base")?.focus).toBe(base.focus);
    expect(result.others.get("base")?.dirty).toBe(true);
    expect(storage.size).toBe(0);
    expect(() => resumeGuestDrafts(source,guides,preset.guide.scopeKey,nonce)).toThrow();
  });

  it("never consumes a valid handoff if an unrelated source, stale version, mismatched active scope or missing second guide is requested", () => {
    const {nonce} = prepare();
    for (const mismatch of [{...source,key:"other"},{...source,version:"other"}]) {
      expect(() => resumeGuestDrafts(mismatch,guides,preset.guide.scopeKey,nonce)).toThrow();
    }
    expect(() => resumeGuestDrafts(source,guides,"base",nonce)).toThrow();
    expect(() => resumeGuestDrafts(source,guides.slice(1),preset.guide.scopeKey,nonce)).toThrow();
    expect(storage.size).toBe(1);
    expect(resumeGuestDrafts(source,guides,preset.guide.scopeKey,nonce).others.size).toBe(1);
  });

  it("rejects expired, malformed or oversized guest data and never writes an owner run", () => {
    vi.useFakeTimers();
    const {nonce} = prepare();
    vi.advanceTimersByTime(2 * 60 * 60 * 1000 + 1);
    expect(() => resumeGuestDrafts(source,guides,preset.guide.scopeKey,nonce)).toThrow();
    expect(() => resumeGuestDrafts(source,guides,preset.guide.scopeKey,"invalid")).toThrow();
    expect(() => signInWithDraft(source,{...preset,title:"x".repeat(1_000_001)},new Map())).toThrow();
    expect(() => signInWithDraft(source,{...preset,saved:ownerRun()},new Map())).toThrow();
    expect(storage.size).toBe(1);
  });

  it("requires a complete write and read-back before returning the login destination", () => {
    const original = JSON.stringify([base,preset]);
    vi.spyOn(store,"setItem").mockImplementationOnce(() => { throw new Error("Quota exceeded"); })
      .mockImplementationOnce(() => {});
    expect(prepare).toThrow();
    expect(prepare).toThrow();
    expect(JSON.stringify([base,preset])).toBe(original);
    expect(storage.size).toBe(0);
  });
});

function ownerRun():ExplorerRun {
  return {...progressOf(preset), id:"local", title:preset.title, revision:1, sourceVersion:source.version,
    ref:source.ref, scopeKey:preset.guide.scopeKey, updatedAt:"2026-12-17T00:00:00Z", shareToken:null};
}

describe("exact scope addressing and saved routes", () => {
  it.each(["me_necropolis_quest", "a07_ch01_q01"])(
    "can select every path directly at phone fit and desktop zoom on %s", async id => {
      const map = (await loadQuestMap(id))!;
      const quest = projectQuestSource(findQuest(id)!,map);
      const board = regionBoardGeometry(map);
      const targets = buildPathTargets(board.edges, board.point);
      const draft = startDraft(quest,basePlanGuide(quest),[]);
      expect(targets.segments).toHaveLength(board.edges.length);
      if (id === "a07_ch01_q01") {
        expect(map.paths).toHaveLength(14);
        expect(map.encounters).toHaveLength(39);
      } else expect(map.encounters).toHaveLength(53);
      for (const scale of [Math.min(302/board.width,350/board.height),1.75]) {
        const reached = new Set<string>();
        for (const segment of targets.segments) {
          const [ax,ay] = segment.start, [bx,by] = segment.end;
          const mx = (ax+bx)/2 + (segment.portal ? .06*(by-ay) : 0);
          const my = (ay+by)/2 - (segment.portal ? .06*(bx-ax) : 0);
          const hit = nearestPath(targets.segments, mx, my, scale);
          // Violet portals cross ordinary lines on both maps. At the
          // crossing require a second, clearer tap instead of rerouting.
          if (hit === "ambiguous") continue;
          expect(hit?.key).toBe(segment.key);
          reached.add(segment.lane);
        }
        // Every lane has an unambiguous segment, even on a narrow phone.
        expect(reached).toEqual(new Set(targets.lanes.keys()));
      }
      for (const choice of describePlanMap(map,draft.route,{},new Set(),vi.fn()).branches) {
        const key = choice.from + ">" + choice.to;
        const lane = targets.lanes.get(key)!;
        expect(lane).toBeTruthy();
        expect(lane.path).toContain("M");
        const tip = lane.segments.at(-1)!;
        const next = routeThrough(quest,draft,{from:tip.from,to:tip.to});
        expect(next.route.choices[choice.from]).toBe(choice.to);
      }
    });

  it("rejects a locked 6.1.3 return edge without overriding the player's earlier choices",async () => {
    const id = "a06_ch01_q03";
    const map = (await loadQuestMap(id))!;
    const loop = projectQuestSource(findQuest(id)!,map);
    const choices = {"25,46":"24,46","25,4":"26,4","28,38":"27,38","25,38":"24,38","25,16":"26,16","25,34":"25,33"};
    const route = resolveRoute(loop,{choices,strict:true});
    const draft = {...startDraft(loop,basePlanGuide(loop),[]),route};
    const choose = vi.fn(), explain = vi.fn();
    const plan = describePlanMap(map,route,{},new Set(),choose,false,explain);
    expect(plan.branches.find(b => b.from === "25,34" && b.to === "24,34")?.state).toBe("locked");
    expect(plan.availableEdges.has("25,34>24,34")).toBe(false);
    plan.onEdge("25,34","24,34");
    expect(choose).not.toHaveBeenCalled();
    expect(explain).toHaveBeenCalledWith(expect.stringMatching(/revisit/i));
    expect(() => routeThrough(loop,draft,{from:"25,34",to:"24,34"})).toThrow(/revisit/i);
    expect(draft.route.choices).toEqual(choices);
    expect(routeThrough(loop,draft,{node:"24,34"}).route.nodes).toContain("24,34");
  });

  it("uses explicit preset keys and preserves unambiguous or pre-existing authored slugs, even when a current preset is hidden", () => {
    const [a,b,c] = guides;
    expect(addressedGuide(guides)).toBe(a);
    expect(addressedGuide(guides,"preset:sample")).toBe(b);
    expect(addressedGuide([a,b],"sample")).toBe(b);
    expect(addressedGuide(guides,"sample")).toBe(c);
    expect(addressedGuide(guides,"sample",ownerRun())).toBe(b);
    expect(addressedGuide(guides,"objective:published",ownerRun())).toBeNull();
    expect(addressedGuide([a,c],"sample",ownerRun())).toBeNull();
    expect(addressedGuide(guides,"missing")).toBeNull();
    expect(addressedGuide([a,{...b,hiddenFromPicker:true},c],undefined,ownerRun())?.scopeKey).toBe(b.scopeKey);
    expect(addressedGuide([...guides,{...c,scopeKey:"objective:second"}],"sample")).toBeNull();
  });

  it("does not override a saved route when a stale URL asks to focus a fight on an inactive branch", () => {
    const saved = ownerRun();
    const target = source.encounters.find(fight => !preset.route.encounters.some(on => on.id === fight.id))!;
    const restored = startDraft(source,preset.guide,[saved],{fight:target.id,node:target.nodeId,path:"2"},saved);
    expect(restored.route.nodes).toEqual(preset.route.nodes);
    expect(restored.focus).not.toBe(target.id);
    expect(restored.saved?.id).toBe(saved.id);
    expect(progressOf(restored)).toEqual(progressOf(preset));
  });

  it("retains the exact tower block, floor and class restriction on direct run links", () => {
    const block:CapturedTowerBlock = JSON.parse(readFileSync(new URL(
      "../../../../src/data/game-quests/tower-backend/blocks/class_cosmic-001.json",import.meta.url),"utf8"));
    const tower = projectTowerSource({tower:{id:"class_cosmic",name:"COSMIC TOWER",blockNumbers:[1]},block,floors:[...block.floors]});
    const draft = startDraft(tower,basePlanGuide(tower),[]);
    expect(draft.guide.restrictions.requiredClasses).toEqual(["COSMIC"]);
    expect(draft.focus).toBe("tower:class_cosmic:block:1:floor:1");
    expect(planHref(tower,{run:"mine"})).toBe("/quests/towers/class_cosmic?block=1&plan=1&run=mine");
  });
});
