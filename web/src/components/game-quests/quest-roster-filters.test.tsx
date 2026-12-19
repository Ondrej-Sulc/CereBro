// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { champions, guide, source } from "@/lib/explorer-quest-runs/test-fixtures";
import type { RunChampion } from "@/lib/explorer-quest-runs/types";
import { RosterPicker } from "./planning/roster-picker";
import { useRunPlanner } from "./planning/use-run-planner";

vi.mock("@/app/actions/explorer-quest-runs", () => ({saveExplorerRun:vi.fn(),setExplorerRunShared:vi.fn()}));

const roster:RunChampion[] = [
  {...champions[0],name:"Alpha",tags:["Machine"]},
  {...champions[1],name:"Bravo",owned:[{stars:6,rank:4}]},
  {...champions[2],name:"Charlie",owned:[{stars:7,rank:2}]},
  {...champions[2],id:4,name:"Delta"},
];
const plan = {...guide,encounters:{a:{
  headline:null,tips:null,videos:[],counterIds:[2,4],restrictions:{minStarLevel:7},
}}};
const effects = {
  effects:[
    {kind:"immunity",name:"Bleed"},
    {kind:"ability",name:"Bleed"},
    {kind:"resistance",name:"Bleed"},
    {kind:"ability",name:"Fury"},
  ],
  champions:{"1":[0,3],"2":[0],"3":[1,2,3],"4":[0,3]},
};
const request = vi.fn();

function Fixture() {
  const [open,setOpen] = useState(false);
  const planner = useRunPlanner({source,guides:[plan],location:{fight:"a"},scopeKey:plan.scopeKey,
    scene:{kind:"tower",blockModifiers:[],floors:[]},
    workspace:{readOnly:false,run:null,runs:[],profileId:"profile",signedIn:true,champions:roster}});
  const pick = planner.selections.a?.counter;
  return <>
    <button id="browse" onClick={() => setOpen(true)}>Browse</button>
    <output>{pick && `${pick.championId} at ${pick.stars} stars`}</output>
    {open && <RosterPicker planner={planner} kind="counter" ownedOnly close={() => setOpen(false)}/>}
  </>;
}

function find(selector:string) {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) throw new Error("Missing " + selector);
  return element;
}
const named = (label:string) => find(`dialog [aria-label="${label}"]`);
const results = () => named("Available champions").textContent;
async function click(element:string | HTMLElement) {
  const target = typeof element === "string" ?
    [...document.querySelectorAll("dialog button")].find(button => button.textContent === element) : element;
  if (!(target instanceof HTMLElement)) throw new Error("Missing button " + element);
  await act(async () => target.click());
}
async function enter(label:string,value:string) {
  const element = named(label);
  await act(async () => {
    if (element instanceof HTMLSelectElement) {
      element.value = value;
      element.dispatchEvent(new Event("change",{bubbles:true}));
    } else {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(element,value);
      element.dispatchEvent(new Event("input",{bubbles:true}));
    }
  });
}

let root:Root;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  vi.stubGlobal("fetch",request.mockResolvedValue({ok:true,json:async () => effects}));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Fixture/>));
  find("#browse").focus();
  await click(find("#browse"));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("Quest champion filters",() => {
  it("keeps the picker and controls mounted through short, long and empty tabs without fetching effects",async () => {
    const sheet = find("dialog[data-picker=true]");
    const search = named("Find a champion");
    const tabs = named("Champion filters");
    await click("Recommended");
    expect(results()).toContain("Delta");
    await enter("Champion class","TECH");
    expect(sheet.textContent).toContain("No champions match");
    await click("My roster");
    expect(results()).toContain("Alpha");
    expect(find("dialog")).toBe(sheet);
    expect(named("Find a champion")).toBe(search);
    expect(named("Champion filters")).toBe(tabs);
    expect(request).not.toHaveBeenCalled();
  });

  it("distinguishes Bleed effects and combines all selected effects with source, class and tag",async () => {
    await click(named("Filters"));
    expect(request).toHaveBeenCalledWith("/api/champions/quest-effects",expect.anything());
    await enter("Find an effect","bleed");
    expect(named("Ability · Bleed")).toBeTruthy();
    expect(named("Resistance · Bleed")).toBeTruthy();
    await enter("Find an effect","bleed immune");
    expect(document.querySelector('[aria-label="Ability · Bleed"]')).toBeNull();
    await click(named("Immunity · Bleed"));
    await enter("Find an effect","Fury");
    await click(named("Ability · Fury"));
    await click("Show 1 champion");
    expect(document.activeElement).toBe(named("Filters"));
    expect(results()).toContain("Alpha");
    expect(results()).not.toMatch(/Bravo|Charlie|Delta/);
    await click("Recommended");
    expect(results()).toContain("Delta");
    expect(results()).not.toContain("Bravo");
    await click("All");
    await enter("Champion class","TECH");
    await enter("Find a champion","#machine");
    expect(results()).toContain("Alpha");
    expect(results()).not.toContain("Delta");
    await click(named("Remove Immunity · Bleed"));
    await enter("Find a champion","Charlie");
    expect(find("dialog").textContent).toContain("No champions match");
    await click("Clear filters");
    expect(results()).toContain("Charlie");
    expect(results()).toContain("Delta");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("keeps locked matches inspectable, commits only a legal choice and resets on reopen",async () => {
    await click(named("Filters"));
    await click("Immunities");
    expect(document.querySelector('[aria-label="Resistance · Bleed"]')).toBeNull();
    await click(named("Immunity · Bleed"));
    await click("Show 2 champions");
    expect(find("dialog li[data-eligible=false]").textContent).toContain("Bravo");
    await click(named("View Bravo counter options"));
    expect(find("dialog").textContent).toContain("Fight requires minimum 7 stars");
    expect(find("output").textContent).toBe("");
    await click(named("Alpha, 7 stars, owned rank 2"));
    expect(find("output").textContent).toBe("1 at 7 stars");
    expect(document.activeElement).toBe(find("#browse"));
    await click(find("#browse"));
    expect(results()).toContain("Charlie");
    expect(results()).toContain("Picked");
    expect(named("Filters").getAttribute("aria-expanded")).toBe("false");
  });

  it("can narrow to eligible copies and restore locked matches without clearing other filters",async () => {
    await click(named("Filters"));
    expect((named("Eligible only") as HTMLInputElement).checked).toBe(false);
    await click(named("Immunity · Bleed"));
    await click(named("Eligible only"));
    await click("Show 1 champion");
    expect(results()).toContain("Alpha");
    expect(results()).not.toMatch(/Bravo|Charlie/);
    await click(named("Remove Eligible only"));
    expect(find("dialog li[data-eligible=false]").textContent).toContain("Bravo");
    expect(results()).not.toContain("Charlie");
    await click(named("Filters"));
    await click(named("Eligible only"));
    await click("Clear filters");
    expect((named("Eligible only") as HTMLInputElement).checked).toBe(false);
    await click("Show 3 champions");
    expect(results()).toContain("Charlie");
  });

  it("matches all effects at a single rarity and labels conditional, manual and owned copies accurately",async () => {
    request.mockResolvedValueOnce({ok:true,json:async () => ({
      effects:effects.effects,champions:{"1":[0,3],"2":[0,3],"3":[0,3]},conditional:{"3":[0]},
      rarities:{"1":{"0":[7],"3":[6]},"2":{"0":[5],"3":[5]},"3":{"0":[7],"3":[7]}},
    })});
    await click(named("Filters"));
    await click(named("Immunity · Bleed"));
    await click(named("Ability · Fury"));
    await click("Show 1 champion");
    expect(results()).not.toMatch(/Alpha|Bravo/);
    expect(results()).toMatch(/Charlie.*7★ R2.*Conditional/);
    await click("All");
    expect(results()).not.toContain("Alpha");
    const bravo = named("View Bravo counter options");
    expect(bravo.textContent).toContain("Other rarity owned");
    expect(bravo.textContent).not.toMatch(/Not in roster|6★|Conditional/);
    await click(named("Filters"));
    expect((named("Ability · Fury") as HTMLInputElement).checked).toBe(true);
    await click(named("Remove Ability · Fury"));
    await click("Show 3 champions");
    expect(results()).toContain("Alpha");
  });

  it("leaves browsing available when the effect dictionary is empty",async () => {
    request.mockResolvedValueOnce({ok:true,json:async () => ({effects:[],champions:{}})});
    await click(named("Filters"));
    expect(find("dialog [role=status]").textContent).toContain("No effects are listed");
    await click("Show 3 champions");
    expect(results()).toContain("Charlie");
  });

  it("recovers from a failed load and empty searches without losing focus, the query or the source tab",async () => {
    request.mockResolvedValueOnce({ok:false});
    await enter("Find a champion","Alpha");
    await click(named("Filters"));
    expect(find("dialog [role=alert]").textContent).toMatch(/load/i);
    await click("Retry");
    await enter("Find an effect","no-such-effect");
    expect(find("dialog").textContent).toContain("No effects match");
    await act(async () => {find("dialog").dispatchEvent(new Event("cancel",{cancelable:true}));});
    expect(document.activeElement).toBe(named("Filters"));
    expect(results()).toContain("Alpha");
    expect(results()).not.toContain("Bravo");
    expect(find("dialog [aria-pressed=true]").textContent).toBe("My roster");
    expect(request).toHaveBeenCalledTimes(2);
  });
});
