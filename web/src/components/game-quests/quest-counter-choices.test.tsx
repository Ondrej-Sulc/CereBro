// @vitest-environment jsdom
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findQuest, loadQuestMap } from "../../../../src/data/game-quests";
import { projectQuestSource } from "@/lib/explorer-planning/graph";
import { basePlanGuide } from "@/lib/explorer-planning/guide-rules";
import { champions, guide, progress, source } from "@/lib/explorer-quest-runs/test-fixtures";
import type { RunChampion } from "@/lib/explorer-quest-runs/types";
import { validateRunProgress } from "@/lib/explorer-quest-runs/validation";
import { saveExplorerRun } from "@/app/actions/explorer-quest-runs";
import type { PlanGuide } from "@/lib/explorer-planning/guide-types";
import { FightPanel } from "./planning/fight-panel";
import { progressOf, startDraft } from "./planning/run-draft";
import type { PlanScreenProps } from "./planning/scene";
import { useRunPlanner } from "./planning/use-run-planner";

vi.mock("@/app/actions/explorer-quest-runs", () => ({saveExplorerRun:vi.fn(),setExplorerRunShared:vi.fn()}));

const roster:RunChampion[] = [
  {...champions[0],name:"First",owned:[{stars:7,rank:3},{stars:6,rank:5}]},
  {...champions[1],name:"Second"},
  {...champions[2],name:"Third"},
  {...champions[0],id:4,name:"My other champion",tags:["Machine"]},
];
const entry = {headline:null,tips:null,videos:[],counterIds:[1,2],restrictions:{}};
const published:PlanGuide = {
  ...guide,encounters:{a:entry},
  counterStats:{a:{
    playerCount:20, featuredIds:[1,2],
    picks:[{championId:1,playerCount:9},{championId:3,playerCount:15}],
  }},
};

function PlannerFixture(props:PlanScreenProps) {
  const panelRef = useRef<HTMLElement>(null);
  const planner = useRunPlanner(props);
  return <>
    <FightPanel planner={planner} scene={props.scene} focusMap={() => {}} panelRef={panelRef}/>
    <button type="button" data-save disabled={!planner.canSave} onClick={() => void planner.save()}>Save</button>
  </>;
}

let root:Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  window.sessionStorage.clear();
  document.body.replaceChildren();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

async function render(plan = published,workspace:Partial<PlanScreenProps["workspace"]> = {},map=source,
  location:PlanScreenProps["location"]={fight:"a"}) {
  await act(async () => root.render(<PlannerFixture source={map} guides={[plan]} location={location}
    scopeKey={plan.scopeKey} scene={{kind:"tower",blockModifiers:[],floors:[]}}
    workspace={{readOnly:false,run:null,runs:[],profileId:"profile",signedIn:true,champions:roster,...workspace}}/>));
}

function find(selector:string) {
  const result = document.querySelector<HTMLElement>(selector);
  if (!result) throw new Error("Missing " + selector);
  return result;
}
const tile = (name:string) => `:is([aria-label^="Pick ${name}, "],[aria-label="View ${name} counter options"])`;
const row = (name:string) => find('[aria-label="Counter choices"] '+tile(name));
const rosterSwitch = 'dialog [role="switch"][aria-label="My roster"]';
const assignmentLabels = () => [...document.querySelectorAll('dialog button[aria-label^="Fight "],dialog button[aria-label^="Floor "]')]
  .map(button => button.ariaLabel);
const openCopies = (name:string,role="counter") => tap(`dialog [aria-label="View ${name} ${role} options"]`);
async function tap(selector:string | HTMLElement) {
  await act(async () => (typeof selector === "string" ? find(selector) : selector).click());
}

describe("Explorer counter choices",() => {
  it("uses a portrait grid for synergies, with direct owned picks and one open chooser for alternatives",async () => {
    await render();
    await tap('[aria-label="Team on this route"] button');
    const dialog = find("dialog");
    const grid = find('dialog ul[aria-label="Available champions"]');
    expect(grid.querySelectorAll("button")).toHaveLength(2);
    expect(find(rosterSwitch).getAttribute("aria-checked")).toBe("true");
    expect(dialog.textContent).not.toMatch(/Recommended|Featured|players|%|Manual/);
    const first = find('dialog [aria-label="View First synergy options"]');
    expect(first.getAttribute("aria-expanded")).toBe("false");
    await tap(first);
    expect(first.getAttribute("aria-expanded")).toBe("true");
    expect(find('dialog [aria-label="Rarity for First"]').querySelectorAll('button[data-owned=true]')).toHaveLength(2);
    await act(async () => { first.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); });
    expect(document.activeElement).toBe(first);
    expect(dialog.querySelector('[aria-label="Rarity for First"]')).toBeNull();
    await tap('dialog [aria-label="My other champion, 7 stars, owned rank 2"]');
    expect(document.querySelector("dialog")).toBeNull();
    expect(find('[aria-label="Remove My other champion from synergies"]')).toBeTruthy();
    await tap('[aria-label="View assignments for My other champion"]');
    expect(find('dialog [aria-label="My other champion"]').textContent).toContain("Synergy · 7★");
    expect(assignmentLabels()).toHaveLength(0);
    await tap('dialog [aria-label="Remove My other champion from synergies"]');
    expect(document.querySelector('[aria-label="View assignments for My other champion"]')).toBeNull();
    expect(document.activeElement).toBe(find('[aria-label="Team on this route"] h2'));
  });

  it("reviews an over-limit team, excluding inactive assignments, and jumps to the exact pre-fight to repair it",async () => {
    const run = {...progress,id:"existing",revision:1,ref:source.ref,sourceVersion:source.version,scopeKey:"base",
      title:"Existing plan",updatedAt:"2026-01-01T10:00:00Z",shareToken:null,
      synergyChampionIds:[3],synergyStars:{"3":6}};
    await render(guide,{run},source,{fight:"boss"});
    expect(find("[data-save]").hasAttribute("disabled")).toBe(true);
    await tap('[aria-label="Review team"]');
    expect(find("dialog h2").textContent).toBe("Team assignments");
    expect(find('dialog [aria-label="First"]').textContent).toContain("Counter");
    expect(find('dialog [aria-label="Second"]').textContent).toContain("Pre-fight");
    expect(find('dialog [aria-label="Third"]').textContent).toContain("Synergy · 6★");
    // Third also counters on the inactive branch at 5★.
    expect(assignmentLabels()).toEqual([
      "Fight 1 · Counter · 7★ · Repeated","Fight 1 · Pre-fight · 6★ · Repeated",
    ]);
    await tap('dialog [aria-label^="Fight 1 · Pre-fight"]');
    expect(document.querySelector("dialog")).toBeNull();
    expect(document.activeElement).toBe(find('[data-focused-fight="a"] [data-kind="prefight"]'));
    await tap('[aria-label="Remove pre-fight"]');
    expect(document.querySelector('[aria-label="Review team"]')).toBeNull();
    expect(find("[data-save]").hasAttribute("disabled")).toBe(false);
    expect(saveExplorerRun).not.toHaveBeenCalled();
  });

  it("shows a tower's actual floor number when jumping to a counter on the current floor",async () => {
    const tower = {...source,ref:{kind:"tower" as const,towerId:"tower",blockNumber:2},
      encounters:source.encounters.map((fight,i) => ({...fight,kind:"floor" as const,floorNumber:i+11}))};
    await render(basePlanGuide(tower),{},tower);
    await tap(row("First"));
    const counter = find('[data-kind="counter"]');
    const scroll = vi.fn();
    counter.scrollIntoView = scroll;
    const portrait = find('[aria-label="View assignments for First"]');
    portrait.focus();
    await tap(portrait);
    await tap('dialog [aria-label="Floor 11 · Counter · 7★ · Repeated"]');
    expect(document.activeElement).toBe(counter);
    expect(scroll).toHaveBeenCalledWith({block:"center"});
  });

  it("combines recommendations, marked picks, ownership and this fight's usage once per champion",async () => {
    await render();
    expect(document.querySelectorAll('[aria-label="Counter choices"] li[data-eligible] > button')).toHaveLength(3);
    expect(row("First").textContent).toMatch(/Owned · 7★ R3/);
    expect(row("First").textContent).toContain("Recommended");
    expect(row("First").textContent).toContain("Featured");
    expect(row("First").textContent).toContain("45%");
    expect(row("Second").textContent).toContain("Not in roster");
    expect(row("Second").textContent).not.toContain("%");
    expect(row("Third").textContent).toContain("75%");
    expect(row("Third").textContent).not.toMatch(/Recommended|Featured/);
    const choices = find('[aria-label="Counter choices"]');
    expect(choices.textContent).not.toMatch(/From my roster|My other champion/);
    expect(choices.querySelector("h3")?.textContent).toBe("Choose counter");
    expect(document.querySelector('[aria-label="Choose counter"],[aria-label="Browse all champions"]')).toBeNull();
    expect(choices.querySelectorAll('[aria-label^="Browse my roster"]')).toHaveLength(1);
    expect(find('[aria-label="Browse my roster · 2 eligible champions"]')).toBeTruthy();
    expect(find("[data-focused-fight]").textContent).toContain("20 players");
    const sources = find('[aria-label="Counter choices"] button[aria-controls]');
    expect(sources.getAttribute("aria-expanded")).toBe("false");
    await tap(sources);
    const note = document.getElementById(sources.getAttribute("aria-controls")!)!;
    expect(note.textContent).toContain("featured players");
    expect(note.textContent).toContain("public or shared plans");
    expect(note.textContent).toContain("at least three players");
    await tap(row("First"));
    expect(find('[data-kind="counter"]').textContent).toContain("7★ R3");
    expect(document.querySelector('[aria-label="Rarity for First"]')).toBeNull();
    await tap(row("First"));
    expect(find('[aria-label="First, 7 stars, owned rank 3"]').getAttribute("aria-pressed")).toBe("true");
    await tap('[aria-label="First, 6 stars, owned rank 5"]');
    expect(document.querySelector('[aria-label="Rarity for First"]')).toBeNull();
    expect(document.activeElement).toBe(row("First"));
    expect(find('[data-kind="counter"]').textContent).toContain("6★ R5");
    expect(document.querySelector('[aria-label^="Browse my roster"],[aria-label="Browse all champions"]')).toBeNull();
    expect(document.querySelectorAll('[aria-label^="Change counter"]')).toHaveLength(1);
    expect(choices.contains(row("Third"))).toBe(true);
    await tap('[aria-label="Next fight"]');
    expect(find("[data-focused-fight]").textContent).not.toMatch(/Recommended|Featured|45%|75%/);
  });

  it.each([true,false])("quick picks the highest guide-compatible copy when owned=%s",async owned => {
    const advice = {key:"six",title:"Up to six stars",videoUrl:null,restrictions:{maxStarLevel:6},
      encounters:{a:{...entry,counterIds:[1]}}};
    const fighter = {...roster[0],obtainable:[5,6,7],owned:owned ? roster[0].owned : []};
    await render({...guide,advice:[advice]},{champions:[fighter]});
    await tap(row("First"));
    expect(find('[data-kind="counter"]').textContent).toContain(owned ? "6★ R5" : "6★ · Manual");
    expect(document.querySelector('[aria-label="Rarity for First"]')).toBeNull();
  });

  it("returns focus to Change after assigning a counter and to My roster after removing it",async () => {
    await render();
    const browse = '[aria-label^="Browse my roster"]';
    const trigger = find(browse);
    trigger.focus();
    await tap(trigger);
    const choice = find('dialog [aria-label="Pick My other champion, 7 stars, owned rank 2"]');
    choice.focus();
    await tap(choice);
    expect(document.activeElement).toBe(find('[aria-label="Change counter · My other champion"]'));
    const remove = find('[aria-label="Remove counter"]');
    remove.focus();
    await tap(remove);
    expect(document.activeElement).toBe(find(browse));
  });

  it("does not mistake suppressed or absent counts for zero or reveal small populations",async () => {
    await render({...guide,counterStats:{a:{playerCount:null,featuredIds:[1],picks:[]}}});
    expect(row("First").textContent).toContain("Featured");
    expect(find("[data-focused-fight]").textContent).not.toMatch(/%|players/);
    await render({...guide,counterStats:{a:{playerCount:1200,featuredIds:[],picks:[
      {championId:1,playerCount:2},{championId:3,playerCount:3},
    ]}}});
    expect(row("Third").textContent).toContain("<1%");
    expect(document.querySelector(tile("First"))).toBeNull();
    await tap('[aria-label^="Browse my roster"]');
    expect(find('dialog '+tile("First")).textContent).not.toContain("%");
  });

  it("identifies Classic usage and marked picks on the fight and in filtered catalog results",async () => {
    const snapshot = {key:"classic",title:"Classic guide",videoUrl:null,encounters:{a:entry},
      counterStats:{a:{...published.counterStats!.a,classicSnapshotAt:"2026-12-19T23:30:00Z"}}};
    await render({...guide,advice:[snapshot]});
    const fight = find('[aria-label="Counter choices"]');
    expect(fight.textContent).toContain("Classic · 19 Dec 2026");
    const source = find('[aria-label="Counter choices"] button[aria-controls]');
    await tap(source);
    expect(fight.textContent).toContain("Classic plans");
    expect(fight.textContent).not.toContain("shared plans");
    await tap('[aria-label^="Browse my roster"]');
    expect(find(rosterSwitch).getAttribute("aria-checked")).toBe("true");
    await tap(rosterSwitch);
    expect(find(rosterSwitch).getAttribute("aria-checked")).toBe("false");
    const popular = [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find(b => b.textContent === "Popular")!;
    await tap(popular);
    expect(find("dialog").textContent).toContain("Classic · 19 Dec 2026");
    const results = [...document.querySelectorAll("dialog li[data-eligible]")];
    expect(results).toHaveLength(2);
    expect(results[0].textContent).toContain("75%");
    expect(results[1].textContent).toContain("45%");
    expect(results[1].textContent).toContain("Featured");
    expect(results[1].textContent).toContain("Recommended");
    await tap(rosterSwitch);
    expect(popular.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelectorAll("dialog li[data-eligible]")).toHaveLength(1);
    expect(find("dialog li[data-eligible]").textContent).toContain("45%");
  });

  it("explains the evidence threshold on a guided fight without suggesting an unpublished percentage",async () => {
    await render({...guide,encounters:{a:entry}});
    const choices = find('[aria-label="Counter choices"]');
    expect(choices.textContent).not.toMatch(/%|Featured|players/);
    await tap('[aria-label="How picks work"]');
    expect(choices.textContent).toContain("featured players");
    expect(choices.textContent).toContain("at least three players");
    expect(choices.textContent).not.toContain("%");
    await tap('[aria-label^="Browse my roster"]');
    await tap('dialog [aria-label="How picks work"]');
    expect(find("dialog").textContent).toContain("at least three players");
  });

  it("opens a searchable roster without a guide and selects a legal copy outside all suggestions",async () => {
    await render(guide);
    expect(find('[aria-label="Counter choices"]').textContent).toContain("No guide or published usage for this fight.");
    expect(row("First").textContent).toContain("7★ R3");
    await tap('[aria-label^="Browse my roster"]');
    expect(find("dialog").textContent).not.toContain("Manual");
    const search = find('dialog input[type="search"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(search,"#Machine");
      search.dispatchEvent(new Event("input",{bubbles:true}));
    });
    expect(find("dialog").textContent).not.toContain("First");
    await tap('dialog [aria-label="Pick My other champion, 7 stars, owned rank 2"]');
    expect(find('[data-kind="counter"]').textContent).toContain("My other champion");
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("keeps a single rarity chooser and returns focus to the trigger that opened it",async () => {
    await render();
    await tap(row("First"));
    const assigned = find('[aria-label="Change rarity · First"]');
    const chooser = '[aria-label="Rarity for First"]';
    await tap(assigned);
    expect(assigned.getAttribute("aria-expanded")).toBe("true");
    await tap(row("First"));
    expect(assigned.getAttribute("aria-expanded")).toBe("false");
    expect(row("First").getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelectorAll(chooser)).toHaveLength(1);
    await tap(assigned);
    expect(row("First").getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelectorAll(chooser)).toHaveLength(1);
    await tap('[aria-label="First, 6 stars, owned rank 5"]');
    expect(assigned.textContent).toContain("6★ R5");
    expect(document.activeElement).toBe(assigned);
    expect(document.querySelector(chooser)).toBeNull();
  });

  it("keeps the catalog and pre-fight reachable without recommendations or a roster",async () => {
    await render(guide,{champions:[roster[1]]});
    const browse = find('[aria-label="Browse all champions"]');
    const prefight = find('[aria-label="Add pre-fight"]');
    expect(browse.compareDocumentPosition(prefight) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(prefight.hasAttribute("disabled")).toBe(false);
    await tap(browse);
    expect(document.querySelector(rosterSwitch)).toBeNull();
    await tap('dialog [aria-label="Pick Second, 6 stars, hypothetical"]');
    expect(find('[data-kind="counter"]').textContent).toContain("6★ · Manual");
  });

  it("offers a guide that covers the exact fight without changing picks or implying a zero percentage",async () => {
    const empty = {key:"no-counter",title:"Other route",videoUrl:null,encounters:{b:entry}};
    const available = {key:"has-counter",title:"Matched route",videoUrl:null,encounters:{a:entry}};
    await render({...guide,advice:[empty,available]});
    expect(find('[aria-label="Counter choices"]').textContent).toContain("No recommendations or published usage for this fight.");
    await tap(row("First"));
    await tap('[aria-label="Show picks from Matched route"]');
    expect(find('ul[aria-label="Recommended counters"]').contains(row("First"))).toBe(true);
    expect(find('[data-kind="counter"]').textContent).toContain("First");
    expect(find('[aria-label="Counter choices"]').textContent).toContain("No featured picks or usage published.");
    expect(find('[aria-label="Counter choices"]').textContent).not.toContain("%");
    sessionStorage.removeItem("cerebro:guide:no-counter");
  });

  it("keeps owned but blocked rarities distinct from eligible manual ones on the same row",async () => {
    const plan = {...published,encounters:{a:{...entry,restrictions:{minStarLevel:7}}}};
    const fighter = {...roster[0],obtainable:[6,7],owned:[{stars:6,rank:5}]};
    await render(plan,{champions:[fighter]});
    expect(document.querySelector('[aria-label^="Browse my roster"]')).toBeNull();
    expect(find('[aria-label="Counter choices"]').textContent).toContain("No owned copies are eligible.");
    await tap('[aria-label="Browse all champions"]');
    expect(find(rosterSwitch).getAttribute("aria-checked")).toBe("false");
    await tap('[aria-label="Close dialog"]');
    expect(find('[aria-label="Counter choices"] h4').textContent).toContain("1 of 1 owned · 0 eligible");
    expect(row("First").textContent).toContain("Owned · 6★ R5");
    expect(row("First").textContent).toContain("Manual 7★");
    await tap(row("First"));
    expect(find('[data-kind="counter"]').textContent).toContain("7★ · Manual");
    await tap(row("First"));
    await tap('[aria-label^="First, 6 stars"]');
    expect(find('[aria-label^="First, 6 stars"]').getAttribute("aria-disabled")).toBe("true");
    expect(find("[data-focused-fight]").textContent).toContain("Fight requires minimum 7 stars");
    expect(find('[data-kind="counter"]').textContent).toContain("7★ · Manual");
    expect(row("First").textContent).toContain("Manual 7★");
    await tap('[aria-label^="Change counter"]');
    await tap(rosterSwitch);
    const tile = find("dialog li[data-eligible=false]");
    expect(tile.textContent).toContain("6★ R5");
    expect(tile.textContent).not.toContain("Picked");
    expect(tile.textContent).not.toContain("Manual");
    expect(tile.textContent).not.toMatch(/On team|Team \d★/);
  });

  it("moves keyboard focus to the first newly shown portrait even on the last page",async () => {
    const champions = Array.from({length:67},(_,i) => ({...roster[3],id:100+i,name:"Pick "+i}));
    await render(guide,{champions});
    await tap('[aria-label^="Browse my roster"]');
    const more = () => [...document.querySelectorAll<HTMLButtonElement>("dialog button")]
      .find(button => button.textContent?.startsWith("More champions"));
    for (const index of [24,60]) {
      more()!.focus();
      await tap(more()!);
      expect(document.activeElement).toBe(find(`dialog [aria-label="Pick Pick ${index}, 7 stars, owned rank 2"]`));
    }
    expect(more()).toBeUndefined();
    expect(find(rosterSwitch).getAttribute("aria-checked")).toBe("true");
    await tap('dialog [aria-label="Pick Pick 66, 7 stars, owned rank 2"]');
    expect(find('[data-kind="counter"]').textContent).toContain("Pick 66");
  });

  it("reports advice for the picked copy, even when a different owned rarity is outside the guide",async () => {
    const advice = {key:"seven",title:"Seven stars",videoUrl:null,restrictions:{minStarLevel:7},
      encounters:{a:{...entry,counterIds:[1]}}};
    const fighter = {...roster[0],obtainable:[6,7],owned:[{stars:6,rank:5}]};
    await render({...guide,advice:[advice]},{champions:[fighter]});
    expect(row("First").textContent).toContain("Outside guide");
    await tap(row("First"));
    expect(find('[data-kind="counter"]').textContent).toContain("6★ R5");
    await tap(row("First"));
    await tap('[aria-label="First, 7 stars, hypothetical"]');
    expect(row("First").textContent).toContain("Manual 7★");
    expect(row("First").textContent).not.toContain("Outside guide");
    await tap('[aria-label^="Change counter"]');
    await tap(rosterSwitch);
    expect(find('dialog li[data-eligible=true]').textContent).toContain("Outside guide");
    expect(find('dialog li[data-eligible=true]').textContent).not.toContain("Picked");
    expect(find('dialog li[data-eligible=true]').textContent).not.toMatch(/On team|Team \d★/);
  });

  it("keeps all owned copies available to inspect and folds blocked hypothetical rarities",async () => {
    const plan = {...published,encounters:{a:{...entry,restrictions:{minStarLevel:7}}}};
    const first = {...roster[0],obtainable:[2,3,4,5,6,7]};
    const second = {...roster[1],obtainable:[4,5,6]};
    await render(plan,{champions:[first,second]});
    await tap('[aria-label^="Browse my roster"]');
    await tap(rosterSwitch);
    await tap('dialog [aria-label="Pick First, 7 stars, owned rank 3"]');
    await tap('[aria-label^="Change counter"]');
    await openCopies("First");
    expect(document.querySelectorAll('dialog [aria-label="Rarity for First"] button[data-owned]')).toHaveLength(2);
    expect(find('dialog [aria-label^="First, 6 stars"]').getAttribute("aria-disabled")).toBe("true");
    const toggle = find('dialog [aria-label="Show 4 locked rarities for First"]');
    await tap(toggle);
    expect(find('dialog [aria-label^="First, 5 stars"]').getAttribute("aria-disabled")).toBe("true");
    await tap(toggle);
    expect(document.querySelector('dialog [aria-label^="First, 5 stars"]')).toBeNull();
    await openCopies("Second");
    expect(document.querySelector('dialog [aria-label="Rarity for First"]')).toBeNull();
    const locked = find('dialog [aria-label="Inspect locked copies of Second"]');
    await tap(locked);
    expect(locked.closest("details")?.open).toBe(true);
    expect(locked.closest("details")?.textContent).toContain("6★ Manual");
    await openCopies("First");
    await tap('[aria-label="Close dialog"]');
    expect(find('[data-kind="counter"]').textContent).toContain("First");
  });

  it("keeps featured and community choices available to guests and omits ownership from shared plans",async () => {
    await render(published,{profileId:null,signedIn:false,champions:roster.map(c => ({...c,owned:[]}))});
    await tap('[aria-label="Browse all champions"]');
    expect(find("dialog").textContent).not.toContain("My roster");
    expect(document.querySelector(rosterSwitch)).toBeNull();
    await act(async () => {find("dialog").dispatchEvent(new Event("cancel",{cancelable:true}));});
    expect(row("Third").textContent).toContain("Manual");
    await tap(row("Third"));
    expect(find('[data-kind="counter"]').textContent).toContain("6★ · Manual");
    expect(find('[data-kind="counter"]').textContent).toContain("Third");
    await render(published,{profileId:null,readOnly:true});
    const panel = find("[data-focused-fight]");
    expect(panel.textContent).toContain("Featured");
    expect(panel.textContent).toContain("75%");
    expect(panel.textContent).not.toMatch(/Owned|Manual|My roster|R3|My other champion|Browse all|Choose counter/);
    expect(panel.querySelector('[data-owned],[aria-label^="Pick "],[aria-label$=" counter options"]')).toBeNull();
  });

  it("shows all recommendations, featured and popular picks and opens other owned options from My roster",async () => {
    const options = Array.from({length:10},(_,i) => ({...roster[1],id:10+i,name:"Guide choice "+i}));
    await render({...guide,encounters:{a:{...entry,counterIds:options.map(c => c.id)}},
      counterStats:{a:{playerCount:100,featuredIds:[2],picks:[{championId:3,playerCount:55}]}}},
      {champions:[...roster,...options]});
    const recommended = find('ul[aria-label="Recommended counters"]');
    expect(recommended.querySelectorAll("button")).toHaveLength(10);
    expect(recommended.contains(row("Guide choice 9"))).toBe(true);
    expect(find('ul[aria-label="Featured picks"]').contains(row("Second"))).toBe(true);
    expect(find('ul[aria-label="Popular picks"]').contains(row("Third"))).toBe(true);
    expect(document.querySelector('ul[aria-label="From my roster"]')).toBeNull();
    expect(row("Guide choice 0").textContent).toContain("Recommended");
    expect(row("Second").textContent).toContain("Featured");
    expect(row("Third").textContent).toContain("55%");
    await tap('[aria-label="Browse my roster · 2 eligible champions"]');
    const rosterRow = find("dialog li[data-eligible=true]");
    expect(rosterRow.textContent).toContain("First");
    expect(rosterRow.textContent).toContain("Owned · 7★ R3");
    const filter = [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find(b => b.textContent === "Featured");
    await tap(filter!);
    expect(find(rosterSwitch).getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector("dialog li[data-eligible]")).toBeNull();
    await tap([...document.querySelectorAll<HTMLButtonElement>("dialog button")].find(b => b.textContent === "Include unowned")!);
    expect(filter!.getAttribute("aria-pressed")).toBe("true");
    expect(find(rosterSwitch).getAttribute("aria-checked")).toBe("false");
    expect(document.querySelectorAll("dialog li")).toHaveLength(1);
    expect(find("dialog li").textContent).toContain("Not in roster");
    await tap('dialog [aria-label="Pick Second, 6 stars, hypothetical"]');
    expect(find('[data-kind="counter"]').textContent).toContain("Second");
  });

  it("keeps all recommendation groups and keyboard focus stable after picking and replacing",async () => {
    const manual = {...roster[1],obtainable:[6,7]};
    const champions = [roster[0],manual,{...roster[2],obtainable:[7]},roster[3],
      {...manual,id:5,name:"Popular",owned:[{stars:6,rank:5}]},{...manual,id:6,name:"Extra"}];
    const advice = {...entry,counterIds:[1,2,6],restrictions:{minStarLevel:7}};
    const stats = {playerCount:20,featuredIds:[3],picks:[
      {championId:5,playerCount:9},{championId:2,playerCount:8},{championId:3,playerCount:3},
    ]};
    await render({...guide,encounters:{a:advice},counterStats:{a:stats}},{champions});
    await tap(row("First"));
    expect(find('[data-kind="counter"]').textContent).toContain("First");
    expect(document.querySelectorAll('[aria-label="Counter choices"] li[data-eligible] > button')).toHaveLength(5);
    expect(document.querySelector(tile("My other champion"))).toBeNull();
    expect(document.activeElement).toBe(row("First"));
    expect(row("Second").textContent).toContain("Recommended");
    expect(row("Third").textContent).toContain("Featured");
    expect(row("Popular").textContent).toContain("45%");
    expect(row("Extra").textContent).toContain("Recommended");

    // The replacement can itself be a less popular community pick.
    const named = {...stats,picks:[...stats.picks,{championId:4,playerCount:3}]};
    await render({...guide,encounters:{a:advice},counterStats:{a:named}},{champions});
    expect(row("My other champion").textContent).toContain("15%");
    await tap(row("My other champion"));
    expect(find('[data-kind="counter"]').textContent).toContain("My other champion");
    expect(document.activeElement).toBe(row("My other champion"));
    expect(document.querySelectorAll('[aria-label="Counter choices"] li[data-eligible] > button')).toHaveLength(6);
  });

  it("changes marked picks with the guide while keeping usage on the same placement",async () => {
    const variant = (key:string,id:number) => ({
      key,title:key,videoUrl:null,encounters:{},
      counterStats:{a:{playerCount:20,featuredIds:[id],picks:[{championId:3,playerCount:10}]}},
    });
    await render({...guide,advice:[variant("alpha",2),variant("beta",1)]});
    expect(row("Second").textContent).toContain("Featured");
    expect(row("Third").textContent).toContain("50%");
    const select = find('[aria-label="Choose a fight guide"]') as HTMLSelectElement;
    await act(async () => {
      select.value = "beta";
      select.dispatchEvent(new Event("change",{bubbles:true}));
    });
    expect(row("First").textContent).toContain("Featured");
    expect(row("Third").textContent).toContain("50%");
    expect(document.querySelector(tile("Second"))).toBeNull();
    sessionStorage.removeItem("cerebro:guide:alpha");
  });

  it.each([false,true])("folds only additional popular picks and resets them on guide and fight changes (shared=%s)",async readOnly => {
    const champions = Array.from({length:20},(_,i) => ({...roster[2],id:i+1,name:"Choice "+(i+1)}));
    const stats = {playerCount:100,featuredIds:[1,7,8,9,10,11],
      picks:champions.map(c => ({championId:c.id,playerCount:c.id+10}))};
    const guideEntry = {...entry,counterIds:[1,2,3,4,5,6]};
    const variant = {key:"long",title:"Long list",videoUrl:null,encounters:{a:guideEntry,boss:guideEntry},
      counterStats:{a:stats,boss:stats}};
    await render({...guide,advice:[variant,{...variant,key:"second",title:"Other guide"}]},{readOnly,champions});
    const list = (label:string) => find(`ul[aria-label="${label}"]`).querySelectorAll("li[data-eligible]");
    const expand = '[aria-label="Show all 9 popular picks"]';
    expect(list("Recommended counters")).toHaveLength(6);
    expect(list("Featured picks")).toHaveLength(5);
    expect(list("Popular picks")).toHaveLength(4);
    expect(list("Popular picks")[0].textContent).toContain("30%");
    expect(list("Popular picks")[3].textContent).toContain("27%");
    await tap(expand);
    expect(list("Popular picks")).toHaveLength(9);
    await tap('[aria-label="Show fewer popular picks"]');
    expect(list("Popular picks")).toHaveLength(4);
    await tap(expand);
    const selector = find('[aria-label="Choose a fight guide"]') as HTMLSelectElement;
    await act(async () => {
      selector.value = "second";
      selector.dispatchEvent(new Event("change",{bubbles:true}));
    });
    expect(list("Popular picks")).toHaveLength(4);
    await tap(expand);
    await tap('[aria-label="Next fight"]');
    expect(list("Popular picks")).toHaveLength(4);
    sessionStorage.removeItem("cerebro:guide:long");
  });

  it("keeps all eligible alternatives in My roster, prioritizing those matching the advice",async () => {
    const advice = {key:"tech",title:"Tech team",videoUrl:null,restrictions:{requiredClasses:["TECH" as const]},
      encounters:{a:{...entry,counterIds:[2]}}};
    const matches = {...roster[0],obtainable:[6],owned:[{stars:6,rank:5}]};
    const others = Array.from({length:5},(_,i) => ({...roster[2],id:10+i,name:"Other "+i,owned:[{stars:7,rank:4}]}));
    await render({...guide,advice:[advice]},{champions:[roster[1],...others,matches]});
    expect(document.querySelector('ul[aria-label="From my roster"]')).toBeNull();
    await tap('[aria-label="Browse my roster · 6 eligible champions"]');
    expect(find("dialog li[data-eligible=true]").textContent).toContain("First");
    expect(document.querySelectorAll("dialog li[data-eligible=true]")).toHaveLength(6);
    await tap('dialog [aria-label="Pick Other 4, 7 stars, owned rank 4, outside guide"]');
    expect(find('[data-kind="counter"]').textContent).toContain("Other 4");
  });

  it("uses Recommended to filter by name without locking legal copies outside the advice",async () => {
    const advice = {key:"seven",title:"Seven stars",videoUrl:null,restrictions:{minStarLevel:7},
      encounters:{a:{...entry,counterIds:[1]}}};
    await render({...guide,advice:[advice]});
    await tap('[aria-label^="Browse my roster"]');
    const suggested = [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find(b => b.textContent === "Recommended")!;
    await tap(suggested);
    expect(document.querySelectorAll("dialog li")).toHaveLength(1);
    await tap('dialog [aria-label="Pick First, 7 stars, owned rank 3"]');
    await tap('[aria-label^="Change counter"]');
    await tap([...document.querySelectorAll<HTMLButtonElement>("dialog button")].find(b => b.textContent === "Recommended")!);
    await openCopies("First");
    const lower = find('dialog [aria-label^="First, 6 stars, owned rank 5, outside guide"]');
    expect(lower.getAttribute("aria-disabled")).toBe("false");
    await tap(lower);
    expect(find('[data-kind="counter"]').textContent).toContain("6★ R5");
    expect(find("[data-focused-fight]").textContent).toContain("First 6★ is outside this guide");
  });

  it("requires confirmation when replacing a counter from the catalog would clear a pre-fight",async () => {
    await render({...guide,unlimitedSwaps:true,teamLimit:null});
    await tap(row("First"));
    await tap('[aria-label="Add pre-fight"]');
    await openCopies("First","pre-fight");
    await tap('dialog [aria-label="First, 7 stars, owned rank 3"]');
    await tap('[aria-label^="Change counter"]');
    await openCopies("First");
    await tap('dialog [aria-label="First, 6 stars, owned rank 5"]');
    expect(find('dialog [role="status"]').textContent).toContain("clears its pre-fight");
    expect(find('[aria-label^="Change pre-fight"]').textContent).toContain("7★ R3");
    const replace = [...document.querySelectorAll<HTMLButtonElement>("dialog button")]
      .find(button => button.textContent === "Replace counter")!;
    await tap(replace);
    expect(find('[data-kind="counter"]').textContent).toContain("6★ R5");
    expect(find('[aria-label="Add pre-fight"]')).toBeTruthy();
  });

  it("explains an older ineligible assignment without silently removing it or losing revives",async () => {
    const plan = {...published,encounters:{a:{...entry,restrictions:{minStarLevel:7}}}};
    const draft = startDraft(source,plan,[],{fight:"a"});
    await render(plan,{run:{
      ...progressOf(draft),id:"existing",revision:1,ref:source.ref,sourceVersion:source.version,scopeKey:"base",
      title:"Existing plan",updatedAt:"2026-01-01T10:00:00Z",shareToken:null,
      selections:{a:{counter:{championId:1,stars:6},prefight:null,revivesUsed:3}},
    }});
    expect(find('[data-kind="counter"]').textContent).toContain("6★ R5");
    expect(find('[data-focused-fight] [role="alert"]').textContent).toContain("Fight requires minimum 7 stars");
    await tap('[aria-label="Remove counter"]');
    expect(document.querySelector('[data-focused-fight] [role="alert"]')).toBeNull();
    expect(find("[data-focused-fight]").textContent).toContain("Revives3");
  });

  it("shows both exact Wheel tags without a guide and allows any matching owned champion",async () => {
    const id = "me_wheelfate2025_2";
    const wheel = projectQuestSource(findQuest(id)!,(await loadQuestMap(id))!);
    const tags = [{id:15,name:"Size: M"},{id:18,name:"Defensive: Utility"}];
    const eligible = {...roster[0],tagRefs:tags};
    const partial = {...roster[3],tagRefs:tags.slice(0,1)};
    await render(basePlanGuide(wheel),{champions:[eligible,partial]},wheel,{fight:wheel.encounters.find(f => f.gameId === "gorr")!.id});
    expect(find("[data-focused-fight]").textContent).toContain("both the Size M and Defensive Utility tags");
    expect(row("First").textContent).toContain("Owned · 7★ R3");
    expect(document.querySelector(tile("My other champion"))).toBeNull();
    await tap('[aria-label^="Browse my roster"]');
    expect(find('dialog [aria-label="Eligible only"]').getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector('dialog '+tile("My other champion"))).toBeNull();
    await tap('dialog [aria-label="Eligible only"]');
    expect(find('dialog [aria-label="Eligible only"]').getAttribute("aria-checked")).toBe("false");
    await openCopies("My other champion");
    expect(find('dialog [aria-label="Counter options for My other champion"]').textContent).toContain("Defensive Utility");
    await tap('dialog [aria-label="Pick First, 7 stars, owned rank 3"]');
    await tap('[aria-label="Change rarity · First"]');
    expect(find('[aria-label^="First, 6 stars"]').getAttribute("aria-disabled")).toBe("true");
    await tap('[aria-label="Cancel counter change"]');
    expect(find('[data-kind="counter"]').textContent).toContain("7★ R3");
    expect(document.querySelector('[aria-label="Team on this route"] button:not([aria-label])')).toBeNull();
    await tap('[aria-label="Add pre-fight"]');
    await openCopies("First","pre-fight");
    await tap('dialog [aria-label="First, 7 stars, owned rank 3"]');
    expect(find('[aria-label^="Change pre-fight"]').textContent).toContain("First");
    await tap('[aria-label="View assignments for First"]');
    expect(assignmentLabels()).toEqual([expect.stringContaining("Counter · 7★"),expect.stringContaining("Pre-fight · 7★")]);
    await tap('dialog [aria-label*="Pre-fight · 7★"]');
    expect(document.activeElement).toBe(find('[data-kind="prefight"]'));
    await tap('[aria-label="Remove counter"]');
    expect(document.querySelector('[aria-label^="Change pre-fight"]')).toBeNull();
    expect(document.querySelector('[aria-label="Add pre-fight"]')).toBeNull();
    expect(find('[aria-label="Team on this route"]').textContent).not.toContain("No champions assigned");
  });

  it("keeps one Wheel guide compact while retaining its title and separate author advice",async () => {
    const id = "me_wheelfate2025_1";
    const wheel = projectQuestSource(findQuest(id)!,(await loadQuestMap(id))!);
    const gorr = wheel.encounters.find(f => f.gameId === "gorr")!.id;
    const plan = {...basePlanGuide(wheel),advice:[{
      key:"wheel",title:"Wheel author",videoUrl:null,restrictions:{minStarLevel:7},
      encounters:{[gorr]:{...entry,restrictions:{requiredClasses:["TECH" as const]}}},
    }]};
    await render(plan,{},wheel,{fight:gorr});
    const selector = find("[data-guide-selector]");
    expect(selector.textContent).toContain("Wheel author");
    expect(selector.textContent).not.toContain("For this guide · 7★");
    expect(find("[data-focused-fight]").textContent).toContain("For this fight · Tech");
    expect(find("[data-focused-fight]").textContent).toContain("7★ champion with the 2024 tag");
    expect(document.querySelector('[aria-label="Add pre-fight"]')).toBeNull();
  });

  it("leads with the current Crucible note and keeps the remaining strategy, tags and video one tap away",async () => {
    const id = "me_crucible_ch02_q02";
    const map = projectQuestSource(findQuest(id)!,(await loadQuestMap(id))!);
    const fight = map.encounters.find(f => f.gameId === "blackpanther_cw")!.id;
    const video = "https://www.youtube.com/watch?v=abcd1234XYZ&t=46s";
    const advice = {key:"crucible",title:"The Crucible guide",videoUrl:null,
      restrictions:{minStarLevel:5,maxStarLevel:7},encounters:{[fight]:{
        ...entry,headline:"Watch the opener",tips:"**Bait** the first special. " + "Keep your distance ".repeat(12) + "then punish.",
        recommendedTags:["Slow","Power control"],videos:[{url:video}],
      }}};
    await render({...basePlanGuide(map),advice:[advice]}, {},map,{fight});
    expect(find("[data-guide-selector]").textContent).toContain("The Crucible guide");
    expect(find("[data-guide-selector]").textContent).toContain("1 of 64 fights");
    const notes = find("[data-focused-fight] details[open]");
    expect(notes.textContent).toContain("Watch the opener");
    expect(notes.textContent).toContain("Bait the first special.");
    expect(notes.textContent).not.toContain("Keep your distance");
    expect(notes.textContent).toContain("2 tags · 1 video");
    expect(notes.querySelector("a")).toBeNull();
    expect(notes.compareDocumentPosition(find('[aria-label="Counter choices"]')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await tap('[aria-label="Read full strategy"]');
    expect(notes.textContent).toContain("then punish.");
    expect(find('[aria-label="Optional suggested tags"]').textContent).toContain("Power control");
    expect(notes.querySelector("a")?.href).toBe(video);
    await tap('[aria-label="Next fight"]');
    expect(find("[data-focused-fight]").textContent).not.toMatch(/Watch the opener|Power control|Video guide/);
    await tap('[aria-label="Previous fight"]');
    expect(find('[aria-label="Read full strategy"]').getAttribute("aria-expanded")).toBe("false");
  });

  it("keeps a subheading with its hidden body instead of ending the preview on it",async () => {
    const tips = "Bait the first special.\r\n \t\r\n  **Before you commit**  \r\n\r\nCheck the timer.";
    await render({...guide,encounters:{a:{...entry,headline:"Check the armor first",tips}}});
    const notes = find("[data-focused-fight] details[open]");
    expect(notes.textContent).toContain("Check the armor first");
    expect(notes.textContent).toContain("Bait the first special.");
    expect(notes.textContent).not.toMatch(/Before you commit|Check the timer/);
    await tap('[aria-label="Read full strategy"]');
    expect(notes.textContent).toContain("Before you commit");
    expect(notes.textContent).toContain("Check the timer.");
  });

  it("pairs a leading subheading with a short excerpt of the next nonblank tip",async () => {
    const tips = " **Before you commit**  \r\n \t\r\n* **Bait the special.** " + "Hold your block ".repeat(18) + "then counter.";
    await render({...guide,encounters:{a:{...entry,tips}}});
    const toggle = find('[aria-label="Read full strategy"]');
    const lead = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(lead.querySelector("strong")?.textContent).toBe("Before you commit");
    expect(lead.textContent).toContain("•Bait the special.");
    expect(lead.textContent).not.toMatch(/\*|then counter/);
    expect(Array.from(lead.textContent ?? "").length).toBeLessThanOrEqual(160);
    await tap(toggle);
    expect(lead.textContent).toContain("then counter.");
  });

  it("shows a fully emphasized tip when a long heading leaves little room for advice",async () => {
    const heading = "Watch the timer ".repeat(9).trim();
    const tips = "**" + heading + "**\n\n**Bait the first special and then punish.**";
    await render({...guide,encounters:{a:{...entry,tips}}});
    const notes = find("[data-focused-fight] details[open]");
    expect(notes.textContent).toContain("Bait the first special and then punish.");
    expect(notes.textContent).not.toContain(heading);
    await tap('[aria-label="Read full strategy"]');
    expect(notes.textContent).toContain(heading);
  });

  it("preserves the headline without an empty disclosure for whitespace-only tips",async () => {
    await render({...guide,encounters:{a:{...entry,headline:"Check the armor first",tips:" \r\n\t\n ".repeat(50)}}});
    expect(find("[data-focused-fight] details[open]").textContent).toContain("Check the armor first");
    expect(document.querySelector('[aria-label="Read full strategy"]')).toBeNull();
  });

  it.each(["**","_","*"])("shortens an unusually long %s bullet without breaking markup or emoji",async marker => {
    const text = "A".repeat(155) + "💥" + "B".repeat(60);
    await render({...guide,encounters:{a:{...entry,tips:`* ${marker}${text}${marker}`}}});
    const toggle = find('[aria-label="Read full strategy"]');
    const lead = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(lead.textContent).toContain("•");
    expect(lead.textContent).toContain("A".repeat(120));
    expect(lead.textContent).not.toMatch(/\*|_|\p{Surrogate}/u);
    expect(lead.textContent).toMatch(/…$/);
    await tap(toggle);
    expect(lead.querySelector(marker === "**" ? "strong" : "em")?.textContent).toBe(text);
  });

  it("blocks reusing a Crucible copy while letting the same champion counter with another rarity",async () => {
    const id = "me_crucible_ch02_q01";
    const map = projectQuestSource(findQuest(id)!,(await loadQuestMap(id))!);
    await render(basePlanGuide(map),{},map,{});
    await tap(row("First"));
    await tap('[aria-label="Next fight"]');
    await tap('[aria-label^="Browse my roster"]');
    await tap('dialog [aria-label="Pick First, 6 stars, owned rank 5"]');
    await tap('[aria-label="Change rarity · First"]');
    const used = find('[aria-label^="First, 7 stars"]');
    expect(used.getAttribute("aria-disabled")).toBe("true");
    await tap(used);
    expect(find('[aria-label="Counter options for First"] [role="status"]').textContent).toContain("same champion rarity");
    expect(find('[data-kind="counter"]').textContent).toContain("6★ R5");
  });

  it("uses the chosen Epoch class gate even for a roster champion absent from advice",async () => {
    const id = "me_pain2024_fin_quest";
    const map = projectQuestSource(findQuest(id)!,(await loadQuestMap(id))!);
    const otherClass = {...roster[1],owned:[{stars:7,rank:5}]};
    await render(basePlanGuide(map),{champions:[roster[0],otherClass]},map,{node:"18,47"});
    expect(row("First")).toBeTruthy();
    expect(document.querySelector(tile("Second"))).toBeNull();
    await tap('[aria-label^="Browse my roster"]');
    expect(find('dialog li[data-eligible=false]').textContent).toContain("SCIENCE or TECH");
    await tap('dialog [aria-label="Pick First, 7 stars, owned rank 3"]');
    expect(find('[data-kind="counter"]').textContent).toContain("First");
  });

  it("counts Epoch slots by copy and keeps each rarity's assignments separate",async () => {
    const id = "me_pain2024_fin_quest";
    const map = projectQuestSource(findQuest(id)!,(await loadQuestMap(id))!);
    const plan = basePlanGuide(map);
    const draft = startDraft(map,plan,[],{path:"0"});
    const [a,b,c,d] = draft.route.encounters;
    const science = {...roster[0],class:"SCIENCE" as const};
    const tech = roster[3];
    const extra = {...tech,id:8,name:"Extra"};
    const catalog = [science,tech,extra];
    const row = (championId:number,stars:number) => ({counter:{championId,stars},prefight:null,revivesUsed:0});
    const run = {...progressOf(draft),id:"epoch",revision:1,ref:map.ref,sourceVersion:map.version,scopeKey:"base",
      title:"Epoch",updatedAt:"2026-01-01T10:00:00Z",shareToken:null,
      synergyChampionIds:[science.id],synergyStars:{[science.id]:7},
      selections:{[a.id]:row(science.id,6),[b.id]:row(science.id,7),[c.id]:row(tech.id,7)}};
    await render(plan,{champions:catalog,run},map,{fight:d.id});
    const team = find('[aria-label="Team on this route"]');
    expect(team.querySelector("h2")?.textContent).toContain("3 / 3");
    expect(team.textContent).toContain("6★");
    expect(team.textContent?.match(/7★/g)).toHaveLength(2);
    expect(team.querySelector('[aria-label="Remove First, 6 stars from synergies"]')).toBeNull();
    await tap('[aria-label="Remove First, 7 stars from synergies"]');
    expect(document.activeElement).toBe(team.querySelector("h2"));
    expect(team.querySelector("h2")?.textContent).toContain("3 / 3");
    await tap('[aria-label^="Browse my roster"]');
    expect(find('dialog li[data-eligible=false]').textContent).toContain("Extra");
    expect(find('dialog li[data-eligible=false]').textContent).toContain("three champion copies");
    await tap('dialog [aria-label="Pick First, 7 stars, owned rank 3"]');
    await tap('[aria-label="Change rarity · First"]');
    await tap('[aria-label="First, 6 stars, owned rank 5"]');
    expect(team.querySelector("h2")?.textContent).toContain("3 / 3");
    vi.mocked(saveExplorerRun).mockImplementationOnce(async input => ({
      ok:true,run:{...run,...validateRunProgress(map,plan,{...input,inactiveChoices:input.inactiveChoices ?? {}},catalog,run),revision:2},
    }));
    await tap("[data-save]");
    expect(saveExplorerRun).toHaveBeenCalledOnce();
    expect(find("[data-save]").hasAttribute("disabled")).toBe(true);
    await tap('[aria-label="View assignments for First, 6 stars"]');
    expect(assignmentLabels()).toEqual([
      `Fight 1 · Counter · 6★ · ${a.name}`,`Fight 4 · Counter · 6★ · ${d.name}`,
    ]);
    await tap('dialog [aria-label^="Fight 1 · Counter"]');
    expect(find("[data-focused-fight]").dataset.focusedFight).toBe(a.id);
    await tap('[aria-label="View assignments for First, 7 stars"]');
    expect(assignmentLabels()).toEqual([`Fight 2 · Counter · 7★ · ${b.name}`]);
    await tap('dialog [aria-label^="Fight 2 · Counter"]');
    expect(find("[data-focused-fight]").dataset.focusedFight).toBe(b.id);
    expect(find("[data-save]").hasAttribute("disabled")).toBe(true);
    await tap('[aria-label="Remove counter"]');
    expect(team.querySelector("h2")?.textContent).toContain("2 / 3");
    await tap('[aria-label^="Browse my roster"]');
    await tap('dialog [aria-label="Pick Extra, 7 stars, owned rank 2"]');
    expect(team.querySelector("h2")?.textContent).toContain("3 / 3");
  });

  it("only calls the assigned Epoch copy a teammate and leaves other stars available in the catalog",async () => {
    const id = "me_pain2024_fin_quest";
    const map = projectQuestSource(findQuest(id)!,(await loadQuestMap(id))!);
    await render(basePlanGuide(map),{champions:[roster[0]]},map,{path:"0"});
    await tap(row("First"));
    await tap(row("First"));
    await tap('[aria-label="First, 6 stars, owned rank 5"]');
    await tap('[aria-label^="Change counter"]');
    await openCopies("First");
    const full = find('dialog [aria-label="Rarity for First"]');
    expect(full.querySelector('[aria-label^="First, 6 stars"]')?.textContent).toContain("On team");
    expect(full.querySelector('[aria-label^="First, 7 stars"]')?.textContent).not.toContain("On team");
    await tap('[aria-label="Close dialog"]');
    await tap('[aria-label="Next fight"]');
    await tap('[aria-label^="Browse my roster"]');
    await tap(rosterSwitch);
    const team = [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find(b => b.textContent === "Team")!;
    await tap(team);
    const tile = find("dialog li[data-eligible=true]");
    expect(tile.textContent).toContain("6★ R5");
    expect(tile.textContent).not.toContain("7★ R3");
    await tap(rosterSwitch);
    expect(team.getAttribute("aria-pressed")).toBe("true");
    expect(find("dialog li[data-eligible=true]").textContent).not.toContain("7★ R3");
    await tap('dialog [aria-label="Pick First, 6 stars, owned rank 5"]');
    expect(find('[aria-label="Team on this route"] h2').textContent).toContain("1 / 3");
  });

  it("keeps ordinary teams counted by champion even when a different rarity is used later",async () => {
    await render(guide);
    await tap('[aria-label^="Browse my roster"]');
    await tap('dialog [aria-label="Pick First, 7 stars, owned rank 3"]');
    await tap('[aria-label="Change rarity · First"]');
    await tap('[aria-label^="First, 6 stars"]');
    await tap('[aria-label^="Change counter"]');
    await openCopies("First");
    expect(find('dialog [aria-label^="First, 6 stars"]').textContent).toContain("On team");
    expect(find('dialog [aria-label^="First, 7 stars"]').textContent).not.toContain("On team");
    await tap('[aria-label="Close dialog"]');
    await tap('[aria-label="Next fight"]');
    expect(row("First").textContent).toContain("Team 6★");
    await tap('[aria-label^="Browse my roster"]');
    expect(find('dialog '+tile("First")).textContent).toContain("Team 6★");
    const team = [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find(b => b.textContent === "Team")!;
    await tap(team);
    await tap('dialog [aria-label="Pick First, 7 stars, owned rank 3"]');
    expect(find('[aria-label="Team on this route"] h2').textContent).toContain("1 / 2");
    await tap('[aria-label="Previous fight"]');
    await tap('[aria-label="View assignments for First"]');
    expect(assignmentLabels()).toEqual([
      "Fight 1 · Counter · 6★ · Repeated","Fight 2 · Counter · 7★ · Repeated",
    ]);
    await tap('dialog [aria-label^="Fight 2 · Counter"]');
    expect(document.activeElement).toBe(find('[data-focused-fight="boss"] [data-kind="counter"]'));
  });

  it("flags an invalid old Epoch pick, allows unchanged owner edits and offers a legal repair",async () => {
    const id = "me_pain2024_fin_quest";
    const map = projectQuestSource(findQuest(id)!,(await loadQuestMap(id))!);
    const plan = basePlanGuide(map);
    const draft = startDraft(map,plan,[],{path:"0"});
    const fight = draft.route.encounters[0].id;
    const wrong = {...roster[1],owned:[{stars:7,rank:3}]};
    await render(plan,{champions:[roster[0],wrong],run:{
      ...progressOf(draft),id:"old",revision:1,ref:map.ref,sourceVersion:map.version,scopeKey:"base",
      title:"Old",updatedAt:"2026-01-01T10:00:00Z",shareToken:null,
      selections:{[fight]:{counter:{championId:wrong.id,stars:7},prefight:null,revivesUsed:0}},
    }},map,{fight});
    expect(find('[aria-label="Team on this route"] [role="alert"]').textContent).toContain("SCIENCE or TECH");
    await tap('[aria-label="Add one revive"]');
    expect(find("[data-save]").hasAttribute("disabled")).toBe(false);
    await tap('[aria-label^="Change counter"]');
    expect(find('dialog li[data-eligible=false]').textContent).toContain("Second");
    await tap('dialog [aria-label="Pick First, 7 stars, owned rank 3"]');
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(find("[data-save]").hasAttribute("disabled")).toBe(false);
  });
});
