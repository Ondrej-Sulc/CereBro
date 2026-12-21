// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { champions, guide, source } from "@/lib/explorer-quest-runs/test-fixtures";
import { RosterPicker } from "./roster-picker";
import { useRunPlanner } from "./use-run-planner";

vi.mock("@/app/actions/explorer-quest-runs", () => ({saveExplorerRun:vi.fn(),setExplorerRunShared:vi.fn()}));

const effects = {
  effects:[
    {kind:"ability",name:"Bleed"}, {kind:"ability",name:"Poison"},
    {kind:"category",name:"Damage",members:[0,1]}, {kind:"immunity",name:"Stun"},
  ],
  champions:{"1":[0,1,3],"2":[0]},
  requiresAwakening:{"1":[1]},
  rarities:{"1":{"3":[6]}},
};
const plan = {...guide,wheelRules:{a:["2024"] as const}};
const eligible = {...champions[0],tags:["2024"],tagRefs:[{id:1,name:"2024"}],owned:[
  {stars:7,rank:2,isAwakened:false},{stars:6,rank:3,isAwakened:true},
]};
function Fixture({allLocked=false}) {
  const planner = useRunPlanner({source,guides:[plan],location:{fight:"a"},scopeKey:plan.scopeKey,
    scene:{kind:"tower",blockModifiers:[],floors:[]},
    workspace:{readOnly:false,run:null,runs:[],profileId:"profile",signedIn:true,
      champions:allLocked ? champions : [eligible,champions[1]]}});
  return <RosterPicker planner={planner} kind="counter" close={() => {}}/>;
}

let root:Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue({ok:true,json:async () => effects}));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});
const named = (label:string) => document.querySelector<HTMLElement>(`dialog [aria-label="${label}"]`)!;
const click = (label:string) => act(async () => named(label).click());
const count = (label:string) => document.getElementById(named(label).getAttribute("aria-describedby")!)?.textContent;

it("defaults Wheel counters to eligible champions and counts each matching champion once",async () => {
  await act(async () => root.render(<Fixture/>));
  expect(named("Available champions").textContent).not.toContain("Champion 2");
  await click("Filters");
  await click("Abilities");
  await click("Categories");
  await click("Immunities");
  expect(count("Ability · Bleed")).toBe("1 matching champion");
  expect(count("Ability · Poison")).toBe("0 matching champions");
  expect(count("Immunity · Stun")).toBe("0 matching champions");
  await click("Eligible only");
  expect(count("Category · Damage")).toBe("2 matching champions");
  expect(count("Ability · Poison")).toBe("1 matching champion");
  await click("Immunity · Stun");
  expect(count("Category · Damage")).toBe("1 matching champion");
  await click("Back to champions");
  expect(document.activeElement).toBe(named("Filters"));
  expect(document.querySelectorAll("dialog li[data-eligible=false]")).toHaveLength(1);
});

it("keeps locked champions available for review when none qualify",async () => {
  await act(async () => root.render(<Fixture allLocked/>));
  expect(document.querySelectorAll("dialog li[data-eligible=false]")).toHaveLength(champions.length);
});
