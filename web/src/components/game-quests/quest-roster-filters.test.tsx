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
  {...champions[0],name:"Alpha",tags:["Machine","Size: M","Defensive: Utility","Mighty Avengers","Female"]},
  {...champions[1],name:"Bravo",owned:[{stars:6,rank:4}],tags:["Size: S","Defensive: Utility","Female"]},
  {...champions[2],name:"Charlie",owned:[{stars:7,rank:2}],tags:["#Male"]},
  {...champions[2],id:4,name:"Delta",tags:["Avengers"]},
];
const plan = {...guide,encounters:{a:{
  headline:null,tips:null,videos:[],counterIds:[2,4],restrictions:{minStarLevel:7},
}}};
const effects = {
  effects:[
    {kind:"immunity",name:"Bleed",iconUrl:"https://storage.googleapis.com/champion-images/mcoc/game-effect-icons/bleed.svg"},
    {kind:"ability",name:"Bleed"},
    {kind:"resistance",name:"Bleed"},
    {kind:"ability",name:"Fury"},
  ],
  champions:{"1":[0,3],"2":[0],"3":[1,2,3],"4":[0,3]},
};
const request = vi.fn();

function Fixture({available=roster}:{available?:RunChampion[]}) {
  const [open,setOpen] = useState(false);
  const planner = useRunPlanner({source,guides:[plan],location:{fight:"a"},scopeKey:plan.scopeKey,
    scene:{kind:"tower",blockModifiers:[],floors:[]},
    workspace:{readOnly:false,run:null,runs:[],profileId:"profile",signedIn:true,champions:available}});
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
const effectSearch = () => named("Find an effect") as HTMLInputElement;
const options = () => [...named("Effect suggestions").querySelectorAll<HTMLElement>('[role="option"]')];
const count = (label:string) => document.getElementById(named(label).getAttribute("aria-describedby")!)?.textContent;
async function press(key:string) {
  const event = new KeyboardEvent("keydown",{key,bubbles:true,cancelable:true});
  await act(async () => {effectSearch().dispatchEvent(event);});
  return event;
}
async function click(element:string | HTMLElement) {
  const target = typeof element === "string" ?
    [...document.querySelectorAll("dialog button")].find(button => button.textContent === element || button.firstChild?.nodeValue === element) : element;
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
    expect(named("My roster").getAttribute("aria-checked")).toBe("true");
    await click("Recommended");
    expect(results()).toContain("Bravo");
    expect(results()).not.toContain("Delta");
    await enter("Find a champion","Alpha");
    expect(sheet.textContent).toContain("No matches in your roster.");
    await click("All");
    expect(results()).toContain("Alpha");
    expect(named("My roster").getAttribute("aria-checked")).toBe("true");
    expect(find("dialog")).toBe(sheet);
    expect(named("Find a champion")).toBe(search);
    expect(named("Champion filters")).toBe(tabs);
    expect(request).not.toHaveBeenCalled();
  });

  it("distinguishes Bleed effects and combines all selected effects with source, class and tag",async () => {
    await click(named("Filters"));
    expect(document.querySelector('[aria-label="Champion filters"]')).toBeNull();
    expect(document.querySelector('[aria-label="Find a champion"]')).toBeNull();
    expect(named("Immunities").getAttribute("aria-pressed")).toBe("false");
    const icon = '[aria-hidden="true"][data-variant="badge"] > img';
    const artwork = "/api/game-icons/game-effect-icons/bleed.svg";
    expect(named("Immunity · Bleed").querySelector<HTMLImageElement>(icon)?.src).toContain(artwork);
    expect(named("Ability · Fury").querySelector('[aria-hidden="true"][data-effect-icon]')).toBeTruthy();
    expect(request).toHaveBeenCalledWith("/api/champions/quest-effects",expect.anything());
    await enter("Find an effect","bleed");
    expect(named("Ability · Bleed")).toBeTruthy();
    expect(named("Resistance · Bleed")).toBeTruthy();
    await enter("Find an effect","bleed immune");
    expect(options()).toEqual([named("Immunity · Bleed")]);
    await click(named("Immunity · Bleed"));
    expect(effectSearch().value).toBe("");
    expect(document.querySelector('[aria-label="Immunity · Bleed"]')).toBeNull();
    expect(named("Remove Immunity · Bleed").querySelector<HTMLImageElement>(icon)?.src).toContain(artwork);
    await enter("Find an effect","Fury");
    await click(named("Ability · Fury"));
    await click("Show 1 champion");
    expect(named("Remove Immunity · Bleed").querySelector<HTMLImageElement>(icon)?.src).toContain(artwork);
    expect(document.activeElement).toBe(named("Filters"));
    expect(results()).toContain("Alpha");
    expect(results()).not.toMatch(/Bravo|Charlie|Delta/);
    await click("Recommended");
    expect(results()).toBe("");
    await click("Include unowned");
    expect(document.activeElement).toBe(named("My roster"));
    expect(find('dialog [aria-pressed=true]').textContent).toBe("Recommended");
    expect(results()).toContain("Delta");
    expect(results()).not.toMatch(/Alpha|Bravo/);
    await click("All");
    await click(named("Filters"));
    await click(find('dialog button[title="Tech"]'));
    await click("Show 1 champion");
    expect(named("Remove Tech")).toBeTruthy();
    await enter("Find a champion","#machine");
    expect(results()).toContain("Alpha");
    expect(results()).not.toContain("Delta");
    await click(named("Remove Immunity · Bleed"));
    await enter("Find a champion","Charlie");
    expect(find("dialog").textContent).toContain("No champions match");
    await click("Clear filters");
    expect(results()).toContain("Charlie");
    expect((named("Find a champion") as HTMLInputElement).value).toBe("Charlie");
    await enter("Find a champion","");
    expect(results()).toContain("Delta");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("counts effects only on owned recommended copies and preserves eligibility across scope changes",async () => {
    const bravo = {...roster[1],obtainable:[6,7]};
    await act(async () => root.render(<Fixture available={[roster[0],bravo,roster[2],roster[3]]}/>));
    request.mockResolvedValueOnce({ok:true,json:async () => ({
      effects:effects.effects,champions:{"1":[0,3],"2":[0,3],"4":[0,3]},rarities:{"2":{"3":[7]}},
    })});
    await click("Recommended");
    expect(find("dialog li[data-eligible=false]").textContent).toContain("Bravo");
    await click(named("Filters"));
    expect(named("Filter by effects").textContent).toContain("Recommended · My roster");
    expect(count("Immunity · Bleed")).toBe("1 matching champion");
    expect(count("Ability · Fury")).toBe("0 matching champions");
    await click(named("Eligible only"));
    expect(count("Immunity · Bleed")).toBe("0 matching champions");
    await click(named("Back to champions"));
    expect(results()).toBe("");
    await click(named("My roster"));
    expect(named("Eligible only").getAttribute("aria-checked")).toBe("true");
    expect(find("dialog li[data-eligible=true]").textContent).toContain("Bravo");
    expect(results()).not.toMatch(/Alpha|Delta/);
    await click(named("Filters"));
    await click(named("Abilities"));
    expect(count("Ability · Fury")).toBe("1 matching champion");
  });

  it("keeps the name query separate from effects and shows the active scope, class and live counts",async () => {
    await enter("Find a champion","Alpha");
    await click(named("Filters"));
    await click(find('dialog button[title="Tech"]'));
    expect(named("Filter by effects").textContent).toContain("My roster · Tech");
    await click(named("Clear champion search Alpha"));
    await click(named("Abilities"));
    expect(count("Ability · Fury")).toBe("1 matching champion");
    expect(options()[0]).toBe(named("Ability · Fury"));
    await click(named("Ability · Bleed"));
    expect(named("Abilities").getAttribute("aria-pressed")).toBe("true");
    expect(count("Ability · Fury")).toBe("0 matching champions");
    expect(find("dialog").textContent).toContain("No matches");
    await click("Clear filters");
    expect(named("All classes").getAttribute("aria-pressed")).toBe("true");
    await click(named("Back to champions"));
    expect((named("Find a champion") as HTMLInputElement).value).toBe("");
    expect(results()).toContain("Charlie");
  });

  it("bounds and pages suggestions, ranking exact matches ahead of more common partial matches",async () => {
    request.mockResolvedValueOnce({ok:true,json:async () => ({
      effects:Array.from({length:80}, (_,i) => ({kind:"ability",name:"Trait "+i})),
      champions:{"1":[10],"2":[10]},
    })});
    await click(named("Filters"));
    expect(options()).toHaveLength(6);
    expect(options()[0]).toBe(named("Ability · Trait 10"));
    expect(document.querySelector('[aria-label="Next suggestions"]')).toBeNull();
    await click(named("Abilities"));
    await click(named("Next suggestions"));
    expect(options()).toHaveLength(6);
    expect(document.querySelector('[aria-label="Ability · Trait 10"]')).toBeNull();
    await click(named("Previous suggestions"));
    expect(options()[0]).toBe(named("Ability · Trait 10"));
    await click(named("Next suggestions"));
    await enter("Find an effect","Trait 1");
    expect(options()[0]).toBe(named("Ability · Trait 1"));
    await enter("Find an effect","Trait 79");
    expect(options()).toEqual([named("Ability · Trait 79")]);
    await click(named("Clear effect search"));
    expect(document.activeElement).toBe(effectSearch());
    expect(effectSearch().value).toBe("");
    expect(options()[0]).toBe(named("Ability · Trait 10"));
  });

  it("suggests each Bleed variant ahead of more popular compound names while typing",async () => {
    request.mockResolvedValueOnce({ok:true,json:async () => ({
      effects:[{kind:"ability",name:"Bleed Duration Reduction"}, {kind:"immunity",name:"Bleed"},
        {kind:"resistance",name:"Bleed"}, {kind:"ability",name:"Bleed",direction:"inflict"}],
      champions:{"1":[0,1],"2":[0,2],"3":[0,3]},
    })});
    await click(named("Filters"));
    await enter("Find an effect","blee");
    const labels = options().map(option => option.getAttribute("aria-label"));
    expect(labels.slice(0,3)).toEqual(expect.arrayContaining(["Immunity · Bleed","Resistance · Bleed","Ability · Inflicts Bleed"]));
    expect(labels[3]).toBe("Ability · Bleed Duration Reduction");
  });

  it("keeps focus in the combobox while choosing multiple effects with the keyboard",async () => {
    await click(named("Filters"));
    const input = effectSearch();
    input.focus();
    expect(input.getAttribute("role")).toBe("combobox");
    expect(input.getAttribute("aria-controls")).toBe(named("Effect suggestions").id);
    expect(named("Effect suggestions").getAttribute("role")).toBe("listbox");
    await enter("Find an effect","bleed");
    expect(options()).toHaveLength(3);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    await press("ArrowDown");
    expect(input.getAttribute("aria-activedescendant")).toBe(options()[0].id);
    await press("ArrowDown");
    expect(input.getAttribute("aria-activedescendant")).toBe(options()[1].id);
    await press("ArrowUp");
    const label = options()[0].getAttribute("aria-label");
    await press("Enter");
    expect(named("Remove "+label)).toBeTruthy();
    expect(input.value).toBe("");
    expect(input.hasAttribute("aria-activedescendant")).toBe(false);
    expect(document.activeElement).toBe(input);
    await enter("Find an effect","fur");
    await press("ArrowDown");
    await press("Enter");
    expect(named("Remove Ability · Fury")).toBeTruthy();
    expect(named("Selected filters").querySelectorAll("button")).toHaveLength(2);
    expect(document.activeElement).toBe(input);
  });

  it("uses the same category glyph on unillustrated members, categories and both selected strips",async () => {
    request.mockResolvedValueOnce({ok:true,json:async () => ({
      effects:[{kind:"ability",name:"Unlisted"}, {kind:"category",name:"Death Counters",members:[0]}],
      champions:{"1":[0]},
    })});
    await click(named("Filters"));
    const selector = '[data-effect-icon="category"] > svg';
    const category = named("Category · Death Counters");
    const ability = named("Ability · Unlisted");
    const symbol = category.querySelector(selector)?.innerHTML;
    expect(symbol).toBeTruthy();
    expect(ability.querySelector(selector)?.innerHTML).toBe(symbol);
    await click(category);
    await click(named("Ability · Unlisted"));
    expect(named("Selected filters").querySelectorAll(selector)).toHaveLength(2);
    await click("Show 1 champion");
    expect(named("Selected filters").querySelectorAll(selector)).toHaveLength(2);
  });

  it("searches and combines categories with effects on one copy, excluding selected categories",async () => {
    const alpha = {...roster[0],owned:[{stars:7,rank:4,isAwakened:false},{stars:6,rank:4,isAwakened:true}]};
    await act(async () => root.render(<Fixture available={[alpha,...roster.slice(1)]}/>));
    request.mockResolvedValueOnce({ok:true,json:async () => ({
      effects:[...effects.effects,{kind:"category",name:"Damage",members:[1,3]}],
      champions:{"1":[0,1,3],"2":[0],"3":[0,1]},
      requiresAwakening:{"1":[1]},conditional:{"3":[1]},rarities:{"1":{"0":[7],"3":[6]}},
    })});
    await click(named("Filters"));
    await click(named("Categories"));
    expect(document.querySelector('[aria-label="Ability · Fury"]')).toBeNull();
    await enter("Find an effect","damage");
    await click(named("Category · Damage"));
    expect(named("Remove Category · Damage")).toBeTruthy();
    expect(document.querySelector('[aria-label="Category · Damage"]')).toBeNull();
    await click("Show 2 champions");
    expect(named("View Alpha counter options").textContent).not.toContain("Conditional");
    expect(results()).toMatch(/Charlie.*Conditional/);
    await click(named("Filters"));
    await click(named("Immunities"));
    await click(named("Immunity · Bleed"));
    await click("Show 1 champion");
    expect(named("Filters").textContent).toContain("2 active");
    expect(results()).toContain("Charlie");
    await click(named("Remove Category · Damage"));
    expect(results()).toContain("Alpha");
    await click(named("Filters"));
    await click(named("Categories"));
    await click(named("Category · Damage"));
    await click("Clear filters");
    expect(document.querySelector('[aria-label="Remove Category · Damage"]')).toBeNull();
    expect(named("Category · Damage")).toBeTruthy();
    await click("Show 3 champions");
    expect(request).toHaveBeenCalledOnce();
  });

  it("keeps locked matches inspectable, commits only a legal choice and resets on reopen",async () => {
    await click(named("Filters"));
    await enter("Find an effect","bleed");
    await click(named("Resistances"));
    expect(options()).toEqual([named("Resistance · Bleed")]);
    await click(named("Resistances"));
    expect(options()).toHaveLength(3);
    await click(named("Immunities"));
    expect(document.querySelector('[aria-label="Resistance · Bleed"]')).toBeNull();
    await click(named("Immunity · Bleed"));
    await click("Show 2 champions");
    expect(find("dialog li[data-eligible=false]").textContent).toContain("Bravo");
    await click(named("View Bravo counter options"));
    expect(find("dialog").textContent).toContain("Fight requires minimum 7 stars");
    expect(find("output").textContent).toBe("");
    await click(named("Pick Alpha, 7 stars, owned rank 2"));
    expect(find("output").textContent).toBe("1 at 7 stars");
    expect(document.activeElement).toBe(find("#browse"));
    await click(find("#browse"));
    expect(results()).toContain("Charlie");
    expect(results()).toContain("Picked");
    expect(named("Filters").getAttribute("aria-expanded")).toBe("false");
  });

  it("keeps the strip mounted and returns removed effects to the suggestions",async () => {
    const long = "A longer effect with an activation condition";
    request.mockResolvedValueOnce({ok:true,json:async () => ({
      effects:[{kind:"immunity",name:"Bleed"},{kind:"immunity",name:"Poison"},{kind:"ability",name:long}],
      champions:{"1":[0,1,2]},
    })});
    await click(named("Filters"));
    const strip = named("Selected filters");
    expect(strip.textContent).toContain("Match all effects on one copy");
    await click(named("Immunity · Poison"));
    expect(named("Selected filters")).toBe(strip);
    expect(options()).toHaveLength(2);
    expect(document.querySelector('[aria-label="Immunity · Poison"]')).toBeNull();
    await click(named("Remove Immunity · Poison"));
    expect(strip.querySelectorAll("button")).toHaveLength(0);
    await click(named("Immunity · Poison"));
    await click(named("Immunity · Bleed"));
    await click(named("Ability · "+long));
    expect(strip.querySelectorAll("button")).toHaveLength(3);
    expect(strip.textContent).toContain(long);
    const middle = named("Remove Immunity · Bleed");
    middle.focus();
    await click(middle);
    expect(document.activeElement === named("Remove Ability · "+long)).toBe(true);
    await click(named("Remove Ability · "+long));
    expect(document.activeElement === named("Remove Immunity · Poison")).toBe(true);
    await click(named("Remove Immunity · Poison"));
    expect(document.activeElement === strip).toBe(true);
    expect(strip.textContent).toContain("Match all effects on one copy");
    expect(options()).toHaveLength(3);
    expect(named("Immunity · Poison")).toBeTruthy();
    expect(named("Immunity · Bleed")).toBeTruthy();
  });

  it("reveals only the clipped edge of keyboard-focused filters and leaves pointer and oversize chips alone",async () => {
    await click(named("Filters"));
    for (const effect of ["Immunity · Bleed","Ability · Fury","Resistance · Bleed"]) await click(named(effect));
    const strip = named("Selected filters");
    const first = named("Remove Immunity · Bleed");
    const second = named("Remove Ability · Fury");
    // jsdom has no layout or input modality. Use the measured phone strip widths.
    let width = 422;
    Object.defineProperty(strip,"clientWidth",{get:() => width});
    Object.defineProperties(first,{offsetLeft:{value:0},offsetWidth:{value:130}});
    Object.defineProperties(second,{offsetLeft:{value:136},offsetWidth:{value:192}});
    const keyboard = vi.spyOn(first,"matches").mockReturnValue(true);
    vi.spyOn(second,"matches").mockReturnValue(true);
    strip.scrollLeft = 45;
    first.focus();
    expect(strip.scrollLeft).toBe(0);
    width = 294;
    second.focus();
    expect(strip.scrollLeft).toBe(34);
    keyboard.mockReturnValue(false);
    first.focus();
    expect(strip.scrollLeft).toBe(34);
    strip.scrollLeft = 60;
    second.focus();
    expect(strip.scrollLeft).toBe(60);
    keyboard.mockReturnValue(true);
    width = 110;
    first.focus();
    expect(strip.scrollLeft).toBe(60);
  });

  it("uses displayed quest tags, preferring exact #tag matches across the entire catalog",async () => {
    await enter("Find a champion","size   m");
    expect(results()).toContain("Alpha");
    expect(results()).not.toContain("Bravo");
    await enter("Find a champion","Defensive Utility");
    expect(results()).toContain("Alpha");
    expect(results()).toContain("Bravo");
    await enter("Find a champion"," #  Defensive  :  Utility ");
    expect(results()).toContain("Bravo");
    await enter("Find a champion","#Male");
    expect(results()).toContain("Charlie");
    expect(results()).not.toMatch(/Alpha|Bravo/);
    await enter("Find a champion","#Avengers");
    expect(results()).toBe("");
    await click(named("My roster"));
    expect(results()).toContain("Delta");
    expect(results()).not.toContain("Alpha");
    await enter("Find a champion","#Aveng");
    expect(results()).toContain("Alpha");
    expect(results()).toContain("Delta");
    await enter("Find a champion","#Alpha");
    expect(results()).toBe("");
    await enter("Find a champion","Alpha");
    expect(results()).toContain("Alpha");
  });

  it("distinguishes gains, inflicted effects and unknown directions in search, labels and removable chips",async () => {
    request.mockResolvedValueOnce({ok:true,json:async () => ({
      effects:[
        {kind:"ability",name:"Bleed",direction:"inflict"},
        {kind:"ability",name:"Bleed",direction:"gain"},
        {kind:"ability",name:"Bleed",direction:"unknown"},
      ],
      champions:{"1":[0],"2":[1],"3":[2]},
    })});
    await click(named("Filters"));
    await enter("Find an effect","inflict bleed");
    expect(named("Ability · Inflicts Bleed").textContent).toMatch(/Bleed.*Ability · Inflicts/);
    expect(document.querySelector('[aria-label="Ability · Gains Bleed"]')).toBeNull();
    await click(named("Ability · Inflicts Bleed"));
    await click("Show 1 champion");
    expect(results()).toContain("Alpha");
    await click(named("Remove Ability · Inflicts Bleed"));
    await click(named("Filters"));
    await enter("Find an effect","gain bleed");
    expect(named("Ability · Gains Bleed").textContent).toMatch(/Bleed.*Ability · Gains/);
    expect(document.querySelector('[aria-label="Ability · Inflicts Bleed"]')).toBeNull();
    await enter("Find an effect","unknown bleed");
    await click(named("Ability · Bleed · direction unknown"));
    await click("Show 1 champion");
    expect(results()).toContain("Charlie");
    expect(named("Remove Ability · Bleed · direction unknown")).toBeTruthy();
  });

  it("applies signature requirements per owned rarity, retaining manual and unknown copies conditionally",async () => {
    const available:RunChampion[] = [
      {...roster[0],owned:[{stars:7,rank:4,isAwakened:false},{stars:6,rank:4,isAwakened:true}]},
      {...roster[1],owned:[{stars:6,rank:4,isAwakened:false}]},
      roster[2],roster[3],
    ];
    await act(async () => root.render(<Fixture available={available}/>));
    const all = {"1":[0],"2":[0],"3":[0],"4":[0]};
    request.mockResolvedValueOnce({ok:true,json:async () => ({
      effects:[{kind:"immunity",name:"Bleed"}],champions:all,requiresAwakening:all,
    })});
    await click(named("Filters"));
    await click(named("Immunities"));
    await click(named("Immunity · Bleed"));
    await click("Show 2 champions");
    expect(named("View Alpha counter options").textContent).toContain("6★ R4");
    expect(results()).not.toMatch(/7★ R4|Bravo/);
    expect(results()).toMatch(/Charlie.*Conditional/);
    await click(named("Filters"));
    await click(named("Eligible only"));
    await click("Show 1 champion");
    expect(results()).toContain("Charlie");
    expect(results()).not.toContain("Alpha");
    await click(named("Eligible only"));
    await click(named("My roster"));
    expect(named("View Delta counter options").textContent).toContain("Conditional");
    const bravo = named("View Bravo counter options");
    expect(bravo.textContent).toContain("Conditional");
    expect(bravo.textContent).not.toContain("6★ R4");
  });

  it("can narrow to eligible copies and restore locked matches without clearing other filters",async () => {
    await click(named("Filters"));
    expect((named("Eligible only") as HTMLInputElement).checked).toBe(false);
    await click(named("Immunities"));
    await click(named("Immunity · Bleed"));
    await click(named("Eligible only"));
    await click("Show 1 champion");
    expect(results()).toContain("Alpha");
    expect(results()).not.toMatch(/Bravo|Charlie/);
    await click(named("Eligible only"));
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
    await click(named("Immunities"));
    await click(named("Immunity · Bleed"));
    await click(named("Abilities"));
    await click(named("Ability · Fury"));
    await click("Show 1 champion");
    expect(results()).not.toMatch(/Alpha|Bravo/);
    expect(results()).toMatch(/Charlie.*7★ R2.*Conditional/);
    await click(named("My roster"));
    expect(results()).not.toContain("Alpha");
    const bravo = named("View Bravo counter options");
    expect(bravo.textContent).toContain("Other rarity owned");
    expect(bravo.textContent).not.toMatch(/Not in roster|6★|Conditional/);
    await click(named("Filters"));
    await click(named("Abilities"));
    expect(document.querySelector('[aria-label="Ability · Fury"]')).toBeNull();
    await click(named("Remove Ability · Fury"));
    expect(named("Ability · Fury")).toBeTruthy();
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
    effectSearch().focus();
    await enter("Find an effect","no-such-effect");
    expect(find("dialog").textContent).toContain("No effects match");
    expect((await press("Escape")).defaultPrevented).toBe(true);
    expect(effectSearch().value).toBe("");
    expect(document.activeElement).toBe(effectSearch());
    expect((await press("Escape")).defaultPrevented).toBe(false);
    // jsdom does not dispatch the dialog's native cancel on an unhandled Escape.
    await act(async () => {find("dialog").dispatchEvent(new Event("cancel",{cancelable:true}));});
    expect(document.activeElement).toBe(named("Filters"));
    expect(results()).toContain("Alpha");
    expect(results()).not.toContain("Bravo");
    expect(find("dialog [aria-pressed=true]").textContent).toBe("All");
    expect(named("My roster").getAttribute("aria-checked")).toBe("true");
    expect(request).toHaveBeenCalledTimes(2);
  });
});
