// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import { findQuest, loadQuestMap } from "../../../../src/data/game-quests";
import { projectQuestSource } from "@/lib/explorer-planning/graph";
import { basePlanGuide } from "@/lib/explorer-planning/guide-rules";
import { loadNecropolisChallenges } from "@/lib/explorer-planning/guide-necropolis";
import type { ExplorerRun, RunChampion, SaveRunInput } from "@/lib/explorer-quest-runs/types";
import { PlanScreen } from "./planning/plan-screen";
import { ObjectivePreview } from "./planning/objective-preview";
import { progressOf, startDraft } from "./planning/run-draft";
import type { PlanScreenProps } from "./planning/scene";
import { QuestMapExplorer } from "./quest-map-explorer";

const actions = vi.hoisted(() => ({ saveExplorerRun:vi.fn(), setExplorerRunShared:vi.fn() }));
vi.mock("@/app/actions/explorer-quest-runs", () => actions);
vi.mock("next/link", () => ({
  default: ({ children, prefetch, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {prefetch?:boolean}) => {
    void prefetch;
    return <a {...props}>{children}</a>;
  },
}));

const champion:RunChampion = {
  id:1, gameId:"fixture-1", class:"MUTANT", name:"Owned fighter", slug:null, imageUrl:null,
  tags:[], tagRefs:[], obtainable:[6,7], owned:[{stars:7,rank:4}],
};
const manual = { ...champion, id:2, gameId:"fixture-2", class:"TECH" as const, name:"Manual fighter", owned:[] };
let necro:PlanScreenProps;
let root:Root | undefined;
async function fixture(id:string):Promise<PlanScreenProps> {
  const map = (await loadQuestMap(id))!;
  const source = projectQuestSource(findQuest(id)!,map);
  return {
    source, scene:{kind:"quest",map,features:[],portraits:{}}, guides:[basePlanGuide(source)], scopeKey:"base", location:{},
    workspace:{readOnly:false, run:null, runs:[], profileId:"profile", signedIn:true, champions:[champion,manual]},
  };
}
beforeAll(async () => {
  necro = await fixture("me_necropolis_quest");
  const tags = [
    {id:14,name:"Deathless",category:"Organization"},
    {id:15,name:"Carina's Challengers",category:"Carina's Challenges"},
    {id:76,name:"God",category:"Attributes"},
    {id:33,name:"Cul's Worthy",category:"Organization"},
    {id:63,name:"10 Year Challenge",category:"Carina's Challenges"},
    {id:88,name:"Dimensional Being",category:"Attributes"},
  ];
  const db = {tag:{findMany:vi.fn().mockResolvedValue(tags)}} as unknown as Prisma.TransactionClient;
  necro.guides.push(...await loadNecropolisChallenges(necro.source,db));
});
beforeEach(() => {
  sessionStorage.clear();
  localStorage.removeItem("cerebro:explorer:plan-help-seen");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  vi.stubGlobal("ResizeObserver",class { observe() {} disconnect() {} unobserve() {} });
  window.history.replaceState(null,"","/quests/me_necropolis_quest?plan=1");
});
afterEach(async () => {
  vi.useRealTimers();
  if (root) await act(async () => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});
async function render(element:React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(element));
}
function get(selector:string) {
  const element = document.querySelector(selector);
  if (!element) throw new Error("Missing planner element " + selector);
  return element;
}
async function tap(selector:string) {
  const el = get(selector);
  await act(async () => { el.dispatchEvent(new MouseEvent("click",{ bubbles:true, cancelable:true })); });
}
const openCopies = (name:string,role="counter") => tap(`dialog [aria-label="View ${name} ${role} options"]`);
async function openCatalog() {
  const button = '[aria-label^="Browse my roster"],[aria-label="Browse all champions"]';
  expect(document.querySelectorAll(button)).toHaveLength(1);
  await tap(button);
  const roster = 'dialog [role="switch"][aria-label="My roster"]';
  if (document.querySelector(roster)?.getAttribute("aria-checked") === "true") await tap(roster);
}
const order = () => [...document.querySelectorAll("[data-fight-id]")].map(el => el.getAttribute("data-fight-id"));
function idOf(gameId:string) { return necro.source.encounters.find(f => f.gameId === gameId)!.id; }
function marker(gameId:string) {
  const node = necro.source.encounters.find(f => f.gameId === gameId)!.nodeId;
  return '[data-map-encounter][data-coordinate="' + node + '"]';
}
function record(input:SaveRunInput,id:string):ExplorerRun {
  return {
    id, revision:1, ref:input.ref, scopeKey:input.scopeKey, sourceVersion:input.sourceVersion, title:input.title,
    choices:input.choices, inactiveChoices:input.inactiveChoices ?? {}, selections:input.selections,
    synergyChampionIds:input.synergyChampionIds, synergyStars:input.synergyStars,
    shareToken:null, updatedAt:"2026-12-17T00:00:00.000Z",
  };
}

describe("private run autosave", () => {
  const revive = '[aria-label="Add one revive"]';
  const save = "header [data-plan-save]";
  const wait = (ms = 1500) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  beforeEach(() => {
    vi.useFakeTimers({toFake:["setTimeout","clearTimeout"]});
    actions.saveExplorerRun.mockImplementation(async (input:SaveRunInput) => ({
      ok:true,run:{...record(input,input.id ?? "new"),revision:(input.revision ?? 0)+1},
    }));
  });

  async function savedPlan() {
    const props = await fixture("a05_ch01_q01");
    const draft = startDraft(props.source,props.guides[0],[]);
    const run = record({...progressOf(draft),title:"Test run",profileId:"profile",ref:props.source.ref,
      sourceVersion:props.source.version,scopeKey:"base"},"mine");
    return {...props,location:{run:run.id},workspace:{...props.workspace,run,runs:[run]}};
  }

  it("waits for the first explicit save, debounces edits, then serializes later changes with the accepted revision", async () => {
    const props = await fixture("a05_ch01_q01");
    await render(<PlanScreen {...props}/>);
    const [first,second] = order();
    await tap(revive);
    await wait(3000);
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
    await tap(save);
    expect(get(save).textContent).toBe("Saved");
    let finish!: () => void;
    actions.saveExplorerRun.mockImplementationOnce((input:SaveRunInput) => new Promise(resolve => {
      finish = () => resolve({ok:true,run:{...record(input,"new"),revision:2}});
    }));
    await tap(revive);
    await wait(1000);
    await tap(revive);
    await wait(1499);
    expect(actions.saveExplorerRun).toHaveBeenCalledOnce();
    await wait(1);
    expect(actions.saveExplorerRun).toHaveBeenCalledTimes(2);
    expect(actions.saveExplorerRun.mock.calls[1][0]).toMatchObject({
      id:"new",revision:1,selections:{[first!]:{revivesUsed:3}},
    });
    expect(get(save).textContent).toBe("Saving…");
    expect(get(save).hasAttribute("disabled")).toBe(true);
    expect(get('[aria-label^="My runs"]').hasAttribute("disabled")).toBe(true);
    expect(get('[aria-label="Share this run"]').hasAttribute("disabled")).toBe(true);
    await tap('[aria-label="Next fight"]');
    await tap(revive);
    const address = location.href;
    await wait(4000);
    expect(actions.saveExplorerRun).toHaveBeenCalledTimes(2);
    await act(async () => finish());
    expect(location.href).toBe(address);
    expect(get("[data-focused-fight]").getAttribute("data-focused-fight")).toBe(second);
    expect(get(save).textContent).toBe("Pending");
    await wait();
    expect(actions.saveExplorerRun.mock.calls[2][0]).toMatchObject({
      id:"new",revision:2,selections:{[first!]:{revivesUsed:3},[second!]:{revivesUsed:1}},
    });
    expect(get(save).textContent).toBe("Saved");
    await tap(revive);
    await tap(save);
    await wait(4000);
    expect(actions.saveExplorerRun).toHaveBeenCalledTimes(4);
  });

  it("keeps a conflict visible across edits and saves a separate private run without stale provenance", async () => {
    const props = await savedPlan();
    actions.saveExplorerRun.mockResolvedValueOnce({ok:false,code:"conflict",error:"Run changed elsewhere."});
    await render(<PlanScreen {...props}/>);
    await tap(revive);
    await wait();
    await tap(revive);
    await wait(5000);
    expect(get("header [role=alert]").textContent).toContain("Run changed elsewhere.");
    expect(actions.saveExplorerRun).toHaveBeenCalledOnce();
    expect(window.dispatchEvent(new Event("beforeunload",{cancelable:true}))).toBe(false);
    await tap("[data-plan-save-as-new]");
    const input = actions.saveExplorerRun.mock.calls[1][0];
    expect(input).toMatchObject({createKey:expect.any(String),selections:{[order()[0]!]:{revivesUsed:2}}});
    for (const field of ["copyOf","id","revision"]) expect(input).not.toHaveProperty(field);
    expect(new URL(location.href).searchParams.get("run")).toBe("new");
    expect(window.dispatchEvent(new Event("beforeunload",{cancelable:true}))).toBe(true);
    expect(document.querySelector("[data-plan-save-as-new]")).toBeNull();
  });

  it("pauses offline, resumes on reconnect and requires explicit retries after failed writes", async () => {
    const props = await savedPlan();
    actions.saveExplorerRun.mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ok:false,code:"invalid",error:"Check the team."});
    await render(<PlanScreen {...props}/>);
    await tap(revive);
    await act(async () => { window.dispatchEvent(new Event("offline")); });
    await wait(5000);
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
    expect(get(save).textContent).toContain("Offline");
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await wait();
    expect(get(save).textContent).toBe("Retry save");
    await wait(5000);
    expect(actions.saveExplorerRun).toHaveBeenCalledOnce();
    await tap(save);
    await tap(revive);
    await wait(5000);
    expect(actions.saveExplorerRun).toHaveBeenCalledTimes(2);
    expect(get("header [role=alert]").textContent).toContain("Check the team.");
    await tap(save);
    expect(get(save).textContent).toBe("Saved");
  });

  it("requires a manual save for an owner with a public link and resumes privately after revocation", async () => {
    const props = await savedPlan();
    const run = props.workspace.run;
    run.shareToken = "public";
    actions.setExplorerRunShared.mockResolvedValueOnce({ok:true,run:{...run,shareToken:null,revision:2}});
    await render(<PlanScreen {...props}/>);
    await tap(revive);
    await wait(5000);
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
    await tap('[aria-label="Share this run"]');
    const revoke = [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find(el => el.textContent === "Stop sharing")!;
    await act(async () => revoke.click());
    await wait();
    expect(actions.saveExplorerRun).toHaveBeenCalledWith(expect.objectContaining({id:run.id,revision:2}));
  });

  it("cancels the timer on departure and waits for review of a restored draft", async () => {
    const props = await savedPlan();
    await render(<PlanScreen {...props}/>);
    await tap(revive);
    await act(async () => root!.render(<PlanScreen key="return" {...props}/>));
    await wait(5000);
    expect(get(revive).hasAttribute("disabled")).toBe(true);
    await tap("[data-plan-restore]");
    await wait(5000);
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
    expect(get("[data-focused-fight]").textContent).toContain("Revives1");
    await tap(save);
    expect(actions.saveExplorerRun).toHaveBeenCalledOnce();
    await act(async () => root!.render(<PlanScreen key="fresh" {...props}/>));
    expect(document.querySelector("[data-plan-restore]")).toBeNull();
  });

  it("finishes a pending route save before enabling a switch to another objective", async () => {
    const {source,guides} = necro;
    const draft = startDraft(source,guides[0],[],{path:"2"});
    const run = record({...progressOf(draft),title:"Test run",profileId:"profile",ref:source.ref,
      sourceVersion:source.version,scopeKey:"base"},"mine");
    await render(<PlanScreen {...necro} workspace={{...necro.workspace,run,runs:[run]}} location={{run:run.id}}/>);
    const objectives = '[aria-label^="Choose objective"]';
    const branch = '[data-plan-edge="24,23>24,22"]';
    const initial = order();
    await tap(branch);
    expect(get(objectives).hasAttribute("disabled")).toBe(true);
    await tap("[data-plan-undo]");
    expect(order()).toEqual(initial);
    await wait();
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
    await tap(branch);
    await wait();
    expect(actions.saveExplorerRun).toHaveBeenCalledOnce();
    expect(get(objectives).hasAttribute("disabled")).toBe(false);
    await tap(objectives);
    await tap('[data-objective="carinas-challengers"]');
    await tap(revive);
    await wait(3000);
    expect(actions.saveExplorerRun).toHaveBeenCalledOnce();
    expect(document.querySelector("[data-plan-undo]")).toBeNull();
  });

  it("undoes a removed counter even after autosave advanced the revision", async () => {
    const props = await savedPlan();
    const first = startDraft(props.source,props.guides[0],[]).focus!;
    const counter = {championId:champion.id,stars:7};
    props.workspace.run.selections[first] = {counter,prefight:null,revivesUsed:0};
    await render(<PlanScreen {...props} location={{run:"mine",fight:first}}/>);
    await tap('[aria-label="Remove counter"]');
    await wait();
    expect(actions.saveExplorerRun.mock.calls[0][0].selections).toEqual({});
    await tap("[data-plan-undo]");
    await wait();
    expect(actions.saveExplorerRun.mock.calls[1][0]).toMatchObject({id:"mine",revision:2,selections:{[first]:{counter}}});
    expect(document.querySelector("[data-plan-undo]")).toBeNull();
  });
});

describe("planning on the actual Explorer map", () => {
  it("resumes an owned run once at the first missing counter on its saved route without making an edit", async () => {
    const {source,guides} = necro;
    const draft = startDraft(source,guides[0],[],{path:"2"});
    const [first,second,unfinished,later] = draft.route.encounters;
    const pick = {championId:champion.id,stars:7};
    const run = record({...progressOf(draft),title:"In progress",profileId:"profile",ref:source.ref,
      sourceVersion:source.version,scopeKey:"base",selections:{
        [later.id]:{counter:pick,prefight:null,revivesUsed:0},
        [unfinished.id]:{counter:null,prefight:pick,revivesUsed:2},
        [first.id]:{counter:pick,prefight:null,revivesUsed:0},
        [second.id]:{counter:pick,prefight:null,revivesUsed:0},
      }},"mine");
    const workspace = {...necro.workspace,run,runs:[run]};
    window.history.replaceState(null,"","?plan=1&run=mine");
    const replace = vi.spyOn(window.history,"replaceState");
    const scroll = vi.fn();
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype,"scrollIntoView");
    Object.defineProperty(HTMLElement.prototype,"scrollIntoView",{configurable:true,value:scroll});
    try {
      await render(<StrictMode><PlanScreen {...necro} workspace={workspace} location={{run:run.id}}/></StrictMode>);
      expect(order()).toEqual(draft.route.encounters.map(fight => fight.id));
      const current = get(`[data-focused-fight="${unfinished.id}"]`);
      expect(document.activeElement).toBe(current);
      expect(scroll.mock.contexts[0]).toBe(current);
      expect(scroll).toHaveBeenCalledWith({block:"start"});
      expect(get("[data-plan-save]").textContent).toBe("Saved");
      expect(replace).not.toHaveBeenCalled();
      expect(actions.saveExplorerRun).not.toHaveBeenCalled();
      await tap('[aria-label="Next fight"]');
      expect(get("[data-focused-fight]").getAttribute("data-focused-fight")).toBe(later.id);
      expect(scroll).toHaveBeenCalledOnce();
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype,"scrollIntoView",original);
      else Reflect.deleteProperty(HTMLElement.prototype,"scrollIntoView");
    }
  });

  it("leaves explicit targets, completed runs and read-only views out of automatic resume", async () => {
    const props = await fixture("a05_ch01_q01");
    const draft = startDraft(props.source,props.guides[0],[]);
    const [first,,target] = draft.route.encounters;
    const picked = {counter:{championId:champion.id,stars:7},prefight:null,revivesUsed:0};
    const run = record({...progressOf(draft),title:"Test run",profileId:"profile",ref:props.source.ref,
      sourceVersion:props.source.version,scopeKey:"base",selections:{[first.id]:picked}},"mine");
    const workspace = {...props.workspace,run};
    const cases = [
      {location:{run:run.id,fight:target.id},workspace,expected:target.id},
      {location:{run:run.id,node:target.nodeId},workspace,expected:target.id},
      {location:{run:run.id,region:target.id},workspace,expected:target.id},
      {location:{run:run.id,path:"0"},workspace,expected:first.id},
      {location:{share:"public"},workspace:{...workspace,readOnly:true,profileId:null},expected:first.id},
      {location:{run:run.id},workspace:{...workspace,run:{...run,
        selections:Object.fromEntries(draft.route.encounters.map(fight => [fight.id,picked]))}},expected:first.id},
    ];
    for (const [key,entry] of cases.entries()) {
      const screen = <PlanScreen {...props} key={key} location={entry.location} workspace={entry.workspace}/>;
      if (root) await act(async () => root!.render(screen));
      else await render(screen);
      expect(get("[data-focused-fight]").getAttribute("data-focused-fight")).toBe(entry.expected);
      expect(document.activeElement).not.toBe(get("[data-focused-fight]"));
    }
  });

  it("jumps to fight order and cycles through the remaining counters without advancing on pick", async () => {
    const props = await fixture("a05_ch01_q01");
    const draft = startDraft(props.source,props.guides[0],[]);
    const fights = draft.route.encounters;
    const pick = {championId:champion.id,stars:7};
    for (const [index,fight] of fights.entries()) {
      draft.selections[fight.id] = {counter:index === 0 || index === 2 ? null : pick, prefight:null, revivesUsed:0};
    }
    const run = record({...progressOf(draft),title:"In progress",profileId:"profile",ref:props.source.ref,
      sourceVersion:props.source.version,scopeKey:"base"},"current");
    await render(<PlanScreen {...props} location={{fight:fights[0].id}} workspace={{...props.workspace,run}}/>);
    const count = '[aria-label$="show fight order"]';
    const next = "[data-next-unassigned]";
    expect(get(count).textContent).toBe(`${fights.length-2}/${fights.length} picked`);
    expect(get(next).textContent).toBe("Next unassigned");
    await tap(count);
    expect(document.activeElement).toBe(get("[data-fight-order]"));
    await tap(next);
    expect(document.activeElement).toBe(get(`[data-focused-fight="${fights[2].id}"]`));
    await tap(next);
    expect(document.activeElement).toBe(get(`[data-focused-fight="${fights[0].id}"]`));
    await openCatalog();
    await tap('dialog [aria-label="Pick Owned fighter, 7 stars, owned rank 4"]');
    expect(get("[data-focused-fight]").getAttribute("data-focused-fight")).toBe(fights[0].id);
    await tap(next);
    const lastFight = get(`[data-focused-fight="${fights[2].id}"]`);
    const scroll = vi.fn();
    lastFight.scrollIntoView = scroll;
    await tap(count);
    await tap(next);
    expect(document.activeElement).toBe(lastFight);
    expect(scroll).toHaveBeenCalledWith({block:"start"});
    await openCatalog();
    await tap('dialog [aria-label="Pick Owned fighter, 7 stars, owned rank 4"]');
    expect(get(count).textContent).toBe(`${fights.length}/${fights.length} picked`);
    expect(get('[aria-label="Run progress"] [role="status"]').textContent).toBe("All picked");
    expect(document.querySelector(next)).toBeNull();
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
  });

  it("opens an oversized Gauntlet run for review, revocation and repair before saving or sharing again", async () => {
    const props = await fixture("me_grandmastergauntlet_2");
    const draft = startDraft(props.source,props.guides[0],[]);
    const champions = [1,2,3,4,5,6].map(id => ({...champion,id,gameId:"fixture-"+id,name:"Fighter "+id}));
    for (const [index,fight] of draft.route.encounters.slice(0,5).entries()) {
      draft.selections[fight.id] = {counter:{championId:index+1,stars:7},prefight:null,revivesUsed:0};
    }
    const run = record({...progressOf(draft),synergyChampionIds:[6],synergyStars:{6:7},
      title:"Old Gauntlet",profileId:"profile",ref:props.source.ref,sourceVersion:props.source.version,scopeKey:"base"},"old");
    run.shareToken = "existing-link";
    actions.setExplorerRunShared.mockResolvedValue({ok:true,run:{...run,shareToken:null,revision:2}});
    actions.saveExplorerRun.mockImplementation(async (input:SaveRunInput) => ({
      ok:true,run:{...record(input,run.id),revision:3},
    }));
    await render(<PlanScreen {...props} workspace={{...props.workspace,champions,run,runs:[run]}}/>);
    const team = '[aria-label="Team on this route"]';
    const share = '[aria-label="Share this run"]';
    const review = '[aria-label="Review team"]';
    expect(get(team+" h2").textContent).toContain("6 / 5");
    await tap(share);
    const revoke = [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find(b => b.textContent === "Stop sharing")!;
    await act(async () => revoke.click());
    expect(actions.setExplorerRunShared).toHaveBeenCalledWith({id:run.id,revision:1,shared:false});
    await tap('[aria-label="Close dialog"]');
    expect(get(share).hasAttribute("disabled")).toBe(true);
    await tap('[aria-label="Add one revive"]');
    expect(get("[data-plan-save]").hasAttribute("disabled")).toBe(true);
    await tap(review);
    await tap('dialog [aria-label="Remove Fighter 6 from synergies"]');
    expect(document.querySelector(review)).toBeNull();
    expect(get(team+" h2").textContent).toContain("5 / 5");
    await tap("[data-plan-save]");
    expect(actions.saveExplorerRun).toHaveBeenCalledWith(expect.objectContaining({
      id:run.id,revision:2,synergyChampionIds:[],synergyStars:{},
      selections:{...run.selections,[draft.focus!]:{...run.selections[draft.focus!],revivesUsed:1}},
    }));
    expect(get(share).hasAttribute("disabled")).toBe(false);
  });

  it("saves a partial run from the progress bar and mirrors header save state", async () => {
    const props = await fixture("me_wheelfate2025_1");
    const save = '[aria-label="Run progress"] [data-plan-save]';
    let finish!: () => void;
    actions.saveExplorerRun.mockImplementationOnce((input:SaveRunInput) => new Promise(resolve => {
      finish = () => resolve({ok:true,run:record(input,"partial")});
    }));
    await render(<PlanScreen {...props}/>);
    expect(get('[aria-label="Run progress"]').textContent).toContain("0/13 picked");
    await tap('[aria-label="Add one revive"]');
    expect(get(save).textContent).toBe("Save");
    await tap(save);
    expect(get(save).textContent).toBe("Saving…");
    expect(get(save).hasAttribute("disabled")).toBe(true);
    await act(async () => finish());
    expect(get(save).textContent).toBe("Saved");
    expect(get(save).hasAttribute("disabled")).toBe(true);
    expect(get("header [data-plan-save]").textContent).toBe("Saved");
    await tap('[aria-label="Add one revive"]');
    expect(get(save).hasAttribute("disabled")).toBe(false);
    expect(actions.saveExplorerRun).toHaveBeenCalledOnce();
  });

  it("shows a first-plan tip once and keeps the steps in Plan help without editing the run", async () => {
    const props = await fixture("a05_ch01_q01");
    const tip = 'header [aria-label="Dismiss planning tip"]';
    const toggle = 'header button[aria-expanded]';
    await render(<PlanScreen {...props}/>);
    const initial = order();
    expect(get(tip).parentElement?.textContent).toMatch(/Tap a path.*Open a fight.*pick a champion under Choose counter.*Save run/);
    await tap(tip);
    expect(document.activeElement).toBe(get(toggle));
    expect(document.querySelector(tip)).toBeNull();
    await tap(toggle);
    expect(get('header [aria-label="Plan help"]:not([hidden])').textContent).toContain("Choose counter");
    expect(order()).toEqual(initial);
    expect(get('header [aria-label^="My runs"]').textContent).not.toContain("Unsaved");
    await act(async () => root!.render(<PlanScreen key="next" {...props}/>));
    expect(document.querySelector(tip)).toBeNull();
    expect(get(toggle).getAttribute("aria-expanded")).toBe("false");
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
  });

  it("keeps guest help available when storage is disabled", async () => {
    const props = await fixture("a05_ch01_q01");
    vi.spyOn(window,"localStorage","get").mockImplementation(() => { throw new Error("blocked"); });
    await render(<PlanScreen {...props} workspace={{...props.workspace,profileId:null,signedIn:false}}/>);
    await tap('header button[aria-expanded]');
    expect(get('header [aria-label="Plan help"]:not([hidden])').textContent).toContain("Sign in to save");
  });

  it("keeps the Wheel quest, current run and save action in focus with one guide and notes disclosure", async () => {
    const props = await fixture("me_wheelfate2025_1");
    const video = "https://www.youtube.com/watch?v=abcd1234XYZ";
    props.guides[0].advice = [{key:"wheel",title:"Wheel guide",videoUrl:video,encounters:{}}];
    await render(<PlanScreen {...props}/>);
    expect(get("header h1").textContent).toBe("What Goes Around");
    expect(get('header a[href="/quests/me_wheelfate2025_1"]').textContent).toBe("Wheel of Fate · Round and Round");
    expect(get('header [aria-label^="My runs"]').textContent).toContain("Run 1");
    expect(get("header [data-plan-save]").textContent).toBe("Save run");
    expect(get('[aria-label="Map controls"]').textContent).toContain("13 fights");
    expect(document.querySelector('header [aria-label="New run"],header [aria-label="Choose objective"]')).toBeNull();
    const trigger = "header button[aria-expanded]";
    const toggle = get(trigger);
    expect(toggle.textContent).toBe("Help & guide");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const details = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(details.hidden).toBe(true);
    await tap(trigger);
    expect(details.hidden).toBe(false);
    expect(details.querySelector("a")?.href).toBe(video);
    expect(details.querySelectorAll("a")).toHaveLength(1);
    expect(details.textContent).toContain("Active guide · Wheel guide");
    expect(details.textContent).not.toContain("Switching guides");
    expect(details.textContent).toContain(props.source.notices[0]);
    expect(details.textContent).not.toContain("Fights");
    const jump = details.querySelector("button")!;
    expect(jump.textContent).toBe("View fight guide");
    await act(async () => jump.click());
    expect(document.activeElement).toBe(get("[data-guide-selector]"));
    expect(order()).toHaveLength(13);
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
  });

  it("keeps a custom run name available, labels each run action and guards unsaved picks", async () => {
    const props = await fixture("a05_ch01_q01");
    const draft = startDraft(props.source,props.guides[0],[]);
    const title = "A".repeat(100);
    const run = record({...progressOf(draft),title,profileId:"profile",ref:props.source.ref,
      sourceVersion:props.source.version,scopeKey:"base"},"current");
    await render(<PlanScreen {...props} workspace={{...props.workspace,run,runs:[run]}}/>);
    const menu = 'header [aria-label^="My runs"]';
    expect(get(menu).textContent).toContain(title);
    expect(get(menu).getAttribute("aria-haspopup")).toBe("dialog");
    expect(get("[data-plan-save]").textContent).toBe("Saved");
    await tap('[aria-label="Add one revive"]');
    expect(get(menu).textContent).toContain("Unsaved");
    await tap(menu);
    expect((get("dialog input") as HTMLInputElement).value).toBe(title);
    expect(get("dialog").textContent).toMatch(/Rename/);
    expect(get("dialog").textContent).toMatch(/Switch runs/);
    expect(get("dialog").textContent).toMatch(/Duplicate/);
    expect(get("dialog a[aria-current=page]").getAttribute("href")).toContain("run=current");
    const confirm = vi.spyOn(window,"confirm").mockReturnValue(false);
    await tap('dialog [aria-label="New run"]');
    expect(confirm).toHaveBeenCalledOnce();
    expect(get("dialog")).toBeTruthy();
    await tap('[aria-label="Close dialog"]');
    expect(get('[aria-label="Remove one revive"]').hasAttribute("disabled")).toBe(false);
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
  });

  it("locks run controls while saving and keeps the recovery action with a stale draft", async () => {
    const props = await fixture("a05_ch01_q01");
    let finish!: () => void;
    actions.saveExplorerRun.mockReturnValueOnce(new Promise(resolve => {
      finish = () => resolve({ok:false,code:"stale",error:"The map changed."});
    }));
    await render(<PlanScreen {...props}/>);
    await tap('[aria-label="Add one revive"]');
    await tap("[data-plan-save]");
    expect(get("[data-plan-save]").textContent).toBe("Saving…");
    expect(get("[data-plan-save]").hasAttribute("disabled")).toBe(true);
    expect(get('header [aria-label^="My runs"]').hasAttribute("disabled")).toBe(true);
    await act(async () => finish());
    const error = get('header [role="alert"]');
    expect(error.textContent).toContain("The map changed.");
    expect(error.querySelector("a")?.getAttribute("href")).toBe("/planning/quests");
    expect(get("[data-plan-save]").textContent).toBe("Retry save");
    expect(get('header [aria-label^="My runs"]').hasAttribute("disabled")).toBe(false);
    expect(get('[aria-label="Remove one revive"]').hasAttribute("disabled")).toBe(false);
    expect(actions.saveExplorerRun).toHaveBeenCalledOnce();
  });

  it("keeps a single plan guide visible across fights and links to distinct chapter times privately",async () => {
    const props = await fixture("a05_ch01_q01");
    const guide = props.guides[0];
    const first = startDraft(props.source,guide,[]).route.encounters[0];
    const video = "https://www.youtube.com/watch?v=abcd1234XYZ";
    const chapters = [video + "&t=95s",video + "&t=3603s","https://www.youtube.com/watch?v=abcdef01234"];
    guide.videoUrl = video;
    guide.encounters[first.id] = {
      headline:null,tips:null,counterIds:[],videos:chapters.map(url => ({url})),restrictions:{},
    };
    await render(<PlanScreen {...props}/>);
    const links = () => [...document.querySelectorAll<HTMLAnchorElement>('a[href^="https://www.youtube.com/watch"]')];
    expect(links().map(a => a.href)).toEqual([video,...chapters]);
    expect(links().map(a => a.textContent)).toEqual(["Watch on YouTube","Video guide 1 at 01:35","Video guide 2 at 1:00:03","Video guide 3"]);
    for (const link of links()) {
      expect(link.target).toBe("_blank");
      expect(link.rel).toBe("noopener noreferrer");
      expect(link.getAttribute("referrerpolicy")).toBe("no-referrer");
    }
    expect(document.querySelector("iframe")).toBeNull();
    await tap('[aria-label="Next fight"]');
    expect(links().map(a => a.href)).toEqual([video]);
    expect(document.querySelector("[data-focused-fight] a[target=_blank]")).toBeNull();
    await act(async () => root!.render(<PlanScreen {...props} key="no-video" guides={[{...guide,videoUrl:"",encounters:{}}]}/>));
    expect(links()).toEqual([]);
    expect(document.body.textContent).not.toContain("Watch on YouTube");
  });

  it("shows free-form suggested tags as optional text, separate from actual requirements and counters",async () => {
    const props = await fixture("a05_ch01_q01");
    const guide = props.guides[0];
    const [first,second,third] = startDraft(props.source,guide,[]).route.encounters;
    const blank = {headline:null,tips:null,counterIds:[],videos:[],restrictions:{}};
    const suggestions = ["Slow","<strong>Plain text</strong>","PowerControl".repeat(12),"Slow"];
    guide.encounters = {
      [first.id]:{...blank,recommendedTags:suggestions},
      [second.id]:{...blank,headline:"Fixture advice",counterIds:[manual.id],recommendedTags:["Power control"],
        restrictions:{requiredClasses:["TECH"]}},
      [third.id]:{...blank,recommendedTags:["","  "]},
    };
    const selector = '[data-focused-fight] ul[aria-label="Optional suggested tags"]';
    await render(<PlanScreen {...props}/>);
    const list = get(selector);
    expect(list.closest("details")).toBeNull();
    expect([...list.children].map(element => element.textContent)).toEqual(suggestions);
    expect(list.querySelector("strong,button,a")).toBeNull();
    await openCatalog();
    expect(get("dialog").textContent).not.toMatch(/Slow|Recommended/);
    await tap('dialog [aria-label="Pick Owned fighter, 7 stars, owned rank 4"]');
    expect(get("[data-focused-fight]").textContent).toContain("Owned fighter");
    await tap('[aria-label="Next fight"]');
    const details = get(selector).closest("details")!;
    expect(details.open).toBe(true);
    expect(details.querySelector("summary")?.textContent).toBe("Fight guide");
    expect(get('[data-focused-fight] [data-recommended=true]').textContent).toContain("Manual fighter");
    expect(get(selector).textContent).toBe("Power control");
    await openCatalog();
    expect(get("dialog").textContent).toContain("Tech");
    expect(get("dialog").textContent).not.toContain("Power control");
    expect(document.querySelector('dialog [aria-label^="Pick Owned fighter, 7 stars"]')).toBeNull();
    await tap('dialog [aria-label="Pick Manual fighter, 7 stars, hypothetical"]');
    await tap('[aria-label="Next fight"]');
    expect(document.querySelector(selector)).toBeNull();
    expect(get("[data-focused-fight]").textContent).not.toMatch(/Fight guide|Suggested tags/);
  });

  it("keeps modifiers above the visible strategy and saved pre-fight and revives below recommendations", async () => {
    const props = await fixture("a05_ch01_q01");
    const guide = props.guides[0];
    const draft = startDraft(props.source,guide,[]);
    const [fight] = draft.route.encounters;
    guide.encounters[fight.id] = {
      headline:"Bait the special",tips:"Punish on recovery",counterIds:[champion.id],videos:[],restrictions:{minStarLevel:6},
    };
    const run = record({...progressOf(draft),title:"Saved run",ref:props.source.ref,sourceVersion:props.source.version,
      scopeKey:"base",profileId:"profile",selections:{
        [fight.id]:{counter:{championId:champion.id,stars:7},prefight:{championId:manual.id,stars:7},revivesUsed:1},
      }},"saved");
    await render(<PlanScreen {...props} workspace={{...props.workspace,run,runs:[run]}}/>);
    const panel = get("[data-focused-fight]");
    const [nodes,strategy] = panel.querySelectorAll<HTMLDetailsElement>(":scope > details");
    expect(nodes.querySelector("summary")?.textContent).toMatch(/^Node modifiers · [1-9]\d*$/);
    expect(nodes.open).toBe(false);
    expect(strategy.open).toBe(true);
    expect(strategy.textContent).toContain("Punish on recovery");
    const sections = [
      panel.querySelector("h2")!, [...panel.querySelectorAll("p")].find(p => p.textContent === "6★+")!,
      nodes, strategy, get('[data-kind="counter"]'), get('[aria-label="Recommended counters"]'),
      get('[aria-label="Additional preparation"] [aria-label^="Change pre-fight"]'),
      get('[aria-label="Additional preparation"] [aria-label="Add one revive"]'),
    ];
    for (const [index,element] of sections.slice(1).entries()) {
      expect(sections[index].compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    await tap("[data-focused-fight] details > summary");
    expect(nodes.open).toBe(true);
    expect(strategy.open).toBe(true);
    expect(get("[data-plan-save]").textContent).toBe("Saved");
  });

  it("puts the matched strategy before both the counter action and grid without touching saved picks", async () => {
    const props = await fixture("a05_ch02_q01");
    const guide = props.guides[0];
    const draft = startDraft(props.source,guide,[]);
    const [first,second] = draft.route.encounters;
    const shuri = {...champion,name:"Shuri"};
    const cat = {...manual,name:"Black Cat",owned:[{stars:6,rank:3}]};
    const choices = Array.from({length:9},(_,i) => ({
      ...manual,id:i+3,gameId:"manual-"+i,name:"Option "+i,
      owned:i === 4 ? [{stars:7,rank:2}] : [],
    }));
    guide.encounters[first.id] = {
      headline:"Counter the special",tips:"- **Bait** the first hit\n- *Punish* safely\n<img src=x onerror=alert(1)>",
      counterIds:[...choices.map(c => c.id),cat.id,shuri.id],videos:[],restrictions:{},
    };
    guide.encounters[second.id] = {headline:null,tips:" ",counterIds:[999],videos:[],restrictions:{minStarLevel:6}};
    const run = record({...progressOf(draft),title:"Saved run",ref:props.source.ref,sourceVersion:props.source.version,
      scopeKey:"base",profileId:"profile",selections:{
        [first.id]:{counter:{championId:shuri.id,stars:7},prefight:null,revivesUsed:2},
      }},"saved");
    await render(<PlanScreen {...props} workspace={{...props.workspace,run,runs:[run],champions:[shuri,cat,...choices]}}/>);
    const counter = () => get('[data-kind="counter"]').textContent;
    const option = '[aria-label="Pick Black Cat, 6 stars, owned rank 3"]';
    const cards = () => [...document.querySelectorAll('[aria-label="Counter choices"] li[data-eligible] > button')];
    const box = get('[data-focused-fight] details[open]');
    expect(box.textContent).toContain("Counter the special");
    for (const target of ['[aria-label^="Change counter"]','[aria-label="Counter choices"]']) {
      expect(box.compareDocumentPosition(get(target)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(box.querySelector("em")?.textContent).toBe("Punish");
    expect([...box.querySelectorAll("strong")].some(el => el.textContent === "Bait")).toBe(true);
    await tap('[aria-label="Read full strategy"]');
    expect(box.querySelector("img,script,iframe")).toBeNull();
    expect(box.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(get('[data-fight-id="'+first.id+'"]').textContent).toContain("Guide");
    expect(get('[data-fight-id="'+second.id+'"]').textContent).not.toContain("Guide");
    expect(cards().slice(0,4).map(el => el.ariaLabel)).toEqual([
      "Pick Option 4, 7 stars, owned rank 2", "Pick Black Cat, 6 stars, owned rank 3",
      "View Shuri counter options", "Pick Option 0, 7 stars, hypothetical",
    ]);
    expect(get(option).textContent).toContain("Owned");
    expect(cards()[2].textContent).toContain("Picked");
    expect(cards()[3].textContent).toContain("Not in roster");
    expect(cards()).toHaveLength(11);
    await tap('[aria-label="View Shuri counter options"]');
    expect(document.querySelector("dialog")).toBeNull();
    expect(get('[aria-label="Shuri, 7 stars, owned rank 4"]').getAttribute("aria-pressed")).toBe("true");
    await tap('[aria-label="Cancel counter change"]');
    expect(counter()).toContain("Shuri");
    expect(get("[data-plan-save]").textContent).toBe("Saved");
    await tap(option);
    expect(counter()).toContain("6★ R3");
    await tap('[aria-label="View Black Cat counter options"]');
    await tap('[aria-label="Black Cat, 7 stars, hypothetical"]');
    expect(counter()).toContain("Black Cat");
    expect(counter()).toContain("7★ · Manual");
    expect(get("[data-focused-fight]").textContent).toContain("Revives2");
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
    await tap('[aria-label="Next fight"]');
    expect(get("[data-focused-fight]").textContent).not.toMatch(/Fight guide|Counter the special/);
    expect(document.querySelector('[data-focused-fight] [data-recommended=true]')).toBeNull();
    expect(get("[data-focused-fight]").textContent).toContain("6★+");
  });

  it("uses the same team, role and rarity checks for suggestions as for the main picker", async () => {
    const props = await fixture("a05_ch01_q01");
    const guide = props.guides[0];
    guide.teamLimit = 1;
    const [first,second] = startDraft(props.source,guide,[]).route.encounters;
    const advice = {headline:null,tips:null,counterIds:[champion.id,manual.id],videos:[],restrictions:{}};
    guide.encounters[first.id] = {...advice, restrictions:{minStarLevel:7}};
    guide.encounters[second.id] = advice;
    await render(<PlanScreen {...props}/>);
    const owned = '[aria-label="View Owned fighter counter options"]';
    const choose = '[aria-label="Pick Owned fighter, 7 stars, owned rank 4"]';
    await tap(choose);
    await tap(owned);
    await tap('[aria-label="Show 1 locked rarity for Owned fighter"]');
    const six = get('[aria-label^="Owned fighter, 6 stars"]');
    expect(six.getAttribute("aria-disabled")).toBe("true");
    await tap('[aria-label^="Owned fighter, 6 stars"]');
    expect(get('[data-kind="counter"]').textContent).toContain("7★ R4");
    await tap('[aria-label="Cancel counter change"]');
    await tap('[aria-label="Remove counter"]');
    await tap('[aria-label="Add pre-fight"]');
    await openCopies("Owned fighter","pre-fight");
    await tap('[aria-label="Owned fighter, 7 stars, owned rank 4"]');
    await tap(owned);
    expect(get("[data-focused-fight]").textContent).toContain("Use different champions");
    expect(document.querySelector(choose)).toBeNull();
    await tap('[aria-label="Next fight"]');
    await tap('[aria-label="View Manual fighter counter options"]');
    expect(get("[data-focused-fight]").textContent).toContain("Free a slot");
    expect(document.querySelector('[data-kind="counter"]')).toBeNull();
    await tap(choose);
    expect(get('[data-kind="counter"]').textContent).toContain("Owned fighter");
    expect(get('[aria-label="Team on this route"]').textContent).toContain("1 / 1");
  });

  it("allows manual guest drafts, keeps long tips readable and shows no roster information on shared guides", async () => {
    const props = await fixture("a05_ch01_q01");
    const guide = props.guides[0];
    const first = startDraft(props.source,guide,[]).route.encounters[0];
    guide.encounters[first.id] = {
      headline:"Advice",tips:"- **Bait** the special.\n\n- *Punish* safely.\n" + "- More detail.\n".repeat(16) + "Final note",
      counterIds:[manual.id],videos:[],restrictions:{},
    };
    const guest = {...props.workspace,profileId:null,signedIn:false,champions:[manual]};
    await render(<PlanScreen {...props} workspace={guest}/>);
    const toggle = '[aria-label="Read full strategy"]';
    const button = get(toggle) as HTMLButtonElement;
    expect(button.getAttribute("aria-expanded")).toBe("false");
    const strategy = document.getElementById(button.getAttribute("aria-controls")!)!;
    expect(strategy.querySelector("strong")?.textContent).toBe("Bait");
    expect(strategy.querySelector("em")?.textContent).toBe("Punish");
    expect(strategy.textContent).not.toMatch(/More detail|Final note/);
    expect(button.compareDocumentPosition(get('[aria-label="Counter choices"]')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    button.focus();
    await tap(toggle);
    expect(strategy.textContent).toContain("Final note");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement === button).toBe(true);
    await tap('[aria-label="Collapse strategy"]');
    expect(strategy.textContent).not.toContain("Final note");
    await tap('[aria-label="Pick Manual fighter, 7 stars, hypothetical"]');
    expect(get('[data-kind="counter"]').textContent).toContain("7★ · Manual");
    await tap('[aria-label="View Manual fighter counter options"]');
    await tap('[aria-label="Manual fighter, 6 stars, hypothetical"]');
    expect(get('[data-kind="counter"]').textContent).toContain("6★ · Manual");
    expect(get("[data-plan-save]").textContent).toBe("Sign in to save");
    const shared = {...guest,readOnly:true,champions:[{...manual,name:"Black Cat",owned:[{stars:7,rank:5}]}]};
    const sharedGuide = {...guide,advice:[{key:"shared",title:"Test guide",videoUrl:null,
      guideHref:"/quests/a05_ch01_q01?plan=1&path=1",encounters:guide.encounters}]};
    await act(async () => root!.render(<PlanScreen key="shared" {...props} guides={[sharedGuide]} workspace={shared}/>));
    await tap(toggle);
    expect(get("[data-focused-fight]").textContent).toContain("Final note");
    const box = get('[data-focused-fight] [aria-label="Counter choices"]');
    expect(box.textContent).toContain("Black Cat");
    expect(box.textContent).not.toMatch(/Owned|Manual|R5/);
    expect(box.querySelector('[aria-label^="Pick "],[aria-label$=" counter options"]')).toBeNull();
    expect(document.querySelector('dialog,[data-plan-save],[data-owned],[data-guide-selector] a')).toBeNull();
  });

  it("keeps single-guide discovery, coverage and a fresh guided route separate from the current plan", async () => {
    const props = await fixture("a05_ch02_q01");
    const guide = props.guides[0];
    const route = startDraft(props.source,guide,[]).route.encounters;
    const href = "/quests/a05_ch02_q01?plan=1&path=2&guide=hero";
    const entry = {headline:null,tips:"Use the opening",counterIds:[],videos:[],restrictions:{}};
    guide.advice = [{key:"only",slug:"hero",title:"#Hero only",videoUrl:null,guideHref:href,
      encounters:{[route[1].id]:entry}}];
    await render(<PlanScreen {...props}/>);
    const selector = get("[data-guide-selector]");
    expect(selector.textContent).toContain("#Hero only");
    expect(selector.textContent).toContain("1 of "+route.length);
    expect(selector.querySelector("select")).toBeNull();
    expect(get("[data-focused-fight]").textContent).not.toContain("Use the opening");
    expect(get('[data-fight-id="'+route[1].id+'"]').textContent).toContain("Guide");
    await tap("header button[aria-expanded]");
    const jump = [...document.querySelectorAll<HTMLButtonElement>("header button")].find(button => button.textContent === "View fight guide")!;
    await act(async () => jump.click());
    expect(document.activeElement).toBe(selector);
    const link = get("[data-guide-selector] a");
    expect(link.getAttribute("href")).toBe(href);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(selector.textContent).toContain("Opens a new plan");
    await tap('[aria-label="Next fight"]');
    expect(get("[data-focused-fight]").textContent).toContain("Use the opening");
    const all = {...guide.advice[0],encounters:Object.fromEntries(route.map(fight => [fight.id,entry]))};
    await act(async () => root!.render(<PlanScreen key="full" {...props} guides={[{...guide,advice:[all]}]}/>));
    expect(document.querySelector("[data-guide-selector] a")).toBeNull();
  });

  it("switches guides on the same fight without mixing rules, chapters, suggestions, saved addresses or drafts", async () => {
    const props = await fixture("a05_ch01_q01");
    const guide = props.guides[0];
    const [first,second] = startDraft(props.source,guide,[]).route.encounters;
    const video = "https://www.youtube.com/watch?v=abcd1234XYZ";
    const entry = {headline:null,tips:"Block",counterIds:[champion.id],videos:[{url:video+"&t=125s"}],restrictions:{}};
    guide.encounters[first.id] = {...entry,tips:"Unrelated",restrictions:{requiredClasses:["TECH"]}};
    guide.advice = [
      {key:"a-hero",slug:"hero",title:"The Ordeal | #HERO",videoUrl:video,
        encounters:{[first.id]:{...entry,difficulty:"HARD"},[second.id]:entry}},
      {key:"b-villain",slug:"villain",title:"The Ordeal | #Villian",videoUrl:null,
        encounters:{[first.id]:{...entry,tips:"Evade",counterIds:[manual.id],difficulty:"EASY",videos:[{url:video+"&t=45s"}]}}},
    ];
    const dropdown = () => get('[aria-label="Choose a fight guide"]') as HTMLSelectElement;
    const change = async (value:string) => act(async () => {
      dropdown().value = value;
      dropdown().dispatchEvent(new Event("change",{bubbles:true}));
    });
    const text = () => get("[data-focused-fight]").textContent;
    const links = () => [...document.querySelectorAll('a[href^="https://www.youtube.com/"]')].map(a => a.textContent);
    const storage = "cerebro:guide:a-hero";
    sessionStorage.setItem(storage,"b-villain");
    window.history.replaceState(null,"","/quests/a05_ch01_q01?plan=1&guide=hero");
    actions.saveExplorerRun.mockImplementation(async (input:SaveRunInput) => ({ok:true,run:record(input,"new-save")}));
    try {
      await render(<PlanScreen {...props} location={{guide:"hero"}}/>);
      expect(dropdown().value).toBe("a-hero");
      expect([...dropdown().options].map(option => option.text)).toEqual(["The Ordeal | #Hero","The Ordeal | #Villain"]);
      expect(dropdown().title).toBe("The Ordeal | #Hero");
      await tap("header button[aria-expanded]");
      const help = get('header [aria-label="Help & guides"]');
      expect(help.textContent).toContain("Active guide · The Ordeal | #Hero");
      expect(help.textContent).toContain("recommended counters");
      expect(help.textContent).toContain("Switching guides keeps your route and picks.");
      expect(help.querySelector("button")?.textContent).toBe("Choose guide (2)");
      expect(links()).toEqual(["Watch on YouTube","Video guide 1 at 02:05"]);
      expect(text()).toContain("Guide rating · Hard");
      expect(text()).toContain("Block");
      expect(text()).not.toContain("Unrelated");
      await tap('[aria-label="View Owned fighter counter options"]');
      expect(text()).toContain("Fight requires class");
      await change("b-villain");
      expect(dropdown().title).toBe("The Ordeal | #Villain");
      expect(help.textContent).toContain("Active guide · The Ordeal | #Villain");
      expect(guide.advice[1].title).toBe("The Ordeal | #Villian");
      expect(text()).not.toMatch(/Block|Owned fighter|Hard|Unrelated/);
      expect(get('[data-focused-fight] [data-recommended=true]').textContent).toContain("Manual fighter");
      expect(text()).toContain("Guide rating · Easy");
      expect(text()).toContain("Evade");
      expect(links()).toEqual(["Video guide 1 at 00:45"]);
      expect(new URL(location.href).searchParams.get("guide")).toBe("villain");
      await openCatalog();
      expect(get("dialog").textContent).toContain("Recommended");
      const filter = [...document.querySelectorAll("dialog button")].find(button => button.textContent === "Recommended")!;
      await act(async () => (filter as HTMLButtonElement).click());
      expect(get("dialog").textContent).not.toContain("Owned fighter");
      await tap('dialog [aria-label="Pick Manual fighter, 7 stars, hypothetical"]');
      await tap('[aria-label="Next fight"]');
      expect(dropdown().value).toBe("b-villain");
      expect(text()).not.toMatch(/Block|Evade|Fight guide/);
      await tap('[aria-label="Previous fight"]');
      await tap("[data-plan-save]");
      expect(new URL(location.href).searchParams.get("run")).toBe("new-save");
      const guideDetails = get("[data-focused-fight] details[open]") as HTMLDetailsElement;
      const summary = guideDetails.querySelector("summary")!;
      await act(async () => summary.click());
      expect(guideDetails.open).toBe(false);
      await act(async () => summary.click());
      expect(guideDetails.open).toBe(true);
      await change("a-hero");
      expect(get("[data-focused-fight]").getAttribute("data-focused-fight")).toBe(first.id);
      expect(text()).toContain("Block");
      expect(new URL(location.href).searchParams.get("run")).toBe("new-save");
      expect(new URL(location.href).searchParams.get("guide")).toBe("hero");
      expect(get('[data-kind="counter"]').textContent).toContain("Manual fighter");
      expect(get("[data-plan-save]").textContent).toBe("Saved");
      expect(actions.saveExplorerRun).toHaveBeenCalledOnce();
      expect(JSON.stringify(actions.saveExplorerRun.mock.calls)).not.toMatch(/b-villain|a-hero|guide|Evade/);
      await act(async () => root!.render(<PlanScreen {...props} key="fresh" location={{guide:"unavailable"}}/>));
      expect(dropdown().value).toBe("a-hero");
      await change("b-villain");
      await act(async () => root!.render(<PlanScreen {...props} key="same-tab" location={{}}/>));
      expect(dropdown().value).toBe("b-villain");
      await act(async () => root!.render(<PlanScreen {...props} key="same-tab" location={{guide:"hero"}}/>));
      expect(dropdown().value).toBe("a-hero");
    } finally { sessionStorage.removeItem(storage); }
  });

  it.each(["villain","hero"])("restores the active %s guide through guest sign-in without saving it", async active => {
    const props = await fixture("realm3");
    const route = startDraft(props.source,props.guides[0],[],{path:"13"}).route;
    const fight = route.encounters[0];
    const guest = {...props.workspace,profileId:null,signedIn:false,champions:[manual]};
    const entry = {headline:null,tips:"Help",counterIds:[manual.id],videos:[],restrictions:{}};
    props.guides[0].advice = ["hero","villain"].map(slug => ({
      slug,key:"public-"+slug,title:slug,videoUrl:null,encounters:{[fight.id]:entry},
    }));
    const dropdown = () => get('[aria-label="Choose a fight guide"]') as HTMLSelectElement;
    const storage = "cerebro:guide:public-hero";
    try {
      sessionStorage.setItem(storage,"public-hero");
      window.history.replaceState(null,"","/quests/realm3?plan=1&path=13&guide=villain");
      await render(<PlanScreen {...props} workspace={guest} location={{guide:"villain",path:"13"}}/>);
      expect(dropdown().value).toBe("public-villain");
      if (active === "hero") await act(async () => {
        dropdown().value = "public-hero";
        dropdown().dispatchEvent(new Event("change",{bubbles:true}));
      });
      await tap('[aria-label="Add one revive"]');
      // Intercept the real callback at the navigation boundary. No OAuth or external page.
      const navigation = vi.spyOn(window.history,"replaceState").mockImplementationOnce(() => {
        throw new Error("Stop before leaving the test page");
      });
      await tap("[data-plan-save]");
      const callback = new URL(String(navigation.mock.calls[0][2]),window.location.href);
      navigation.mockRestore();
      const nonce = callback.searchParams.get("resume")!;
      expect(callback.searchParams.get("guide")).toBe(active);
      expect(callback.href).not.toMatch(/public-|revives|championId|share=/);
      expect(sessionStorage.getItem("explorer-plan:"+nonce)).not.toMatch(/public-|hero|villain|guide/i);
      sessionStorage.setItem(storage,active === "hero" ? "public-villain" : "public-hero");
      window.history.replaceState(null,"",callback);
      await act(async () => root!.render(<PlanScreen {...props} key={"back-"+active}
        location={Object.fromEntries(callback.searchParams)}/>));
      expect(dropdown().value).toBe("public-"+active);
      expect(get("[data-focused-fight]").textContent).toContain("Revives1");
      expect(order()).toEqual(route.encounters.map(f => f.id));
      expect(sessionStorage.getItem("explorer-plan:"+nonce)).toBeNull();
    } finally { sessionStorage.removeItem(storage); }
  });

  it("renders edited and withdrawn guidance on refresh while retaining the same draft and active fight", async () => {
    const props = await fixture("a05_ch01_q01");
    const guide = props.guides[0];
    const fight = startDraft(props.source,guide,[]).route.encounters[0];
    const video = "https://www.youtube.com/watch?v=abcd1234XYZ";
    const entry = {headline:null,tips:"Earlier strategy",counterIds:[manual.id],videos:[{url:video}],restrictions:{}};
    const original = {key:"existing",slug:"hero",title:"Earlier title",videoUrl:video,encounters:{[fight.id]:entry}};
    const fresh = {...original,title:"Current title",videoUrl:null,
      encounters:{[fight.id]:{...entry,tips:"Current strategy",videos:[],counterIds:[champion.id]}}};
    const view = (advice:typeof guide.advice) =>
      <PlanScreen {...props} location={{guide:"hero"}} guides={[{...guide,advice}]}/>;
    await render(view([original]));
    await openCatalog();
    await tap('dialog [aria-label="Pick Owned fighter, 7 stars, owned rank 4"]');
    await tap('[aria-label="Change rarity · Owned fighter"]');
    await act(async () => root!.render(view([fresh])));
    expect(document.body.textContent).not.toMatch(/Earlier title|Earlier strategy|Manual fighter|Video guide|Watch on YouTube/);
    expect(document.body.textContent).toContain("Current title");
    expect(document.body.textContent).toContain("Current strategy");
    expect(get('[aria-label="View Owned fighter counter options"]').textContent).toContain("Picked");
    await tap('[aria-label^="Change counter"]');
    const filter = [...document.querySelectorAll("dialog button")].find(button => button.textContent === "Recommended")!;
    await act(async () => (filter as HTMLButtonElement).click());
    await act(async () => root!.render(view(undefined)));
    expect(document.querySelector("[data-guide-selector]")).toBeNull();
    expect(document.body.textContent).not.toMatch(/Current title|Current strategy|Recommended|Fight guide/);
    expect(get("dialog").textContent).toContain("Manual fighter");
    await tap('[aria-label="Close dialog"]');
    expect(get('[data-kind="counter"]').textContent).toContain("Owned fighter");
    expect(get("[data-focused-fight]").getAttribute("data-focused-fight")).toBe(fight.id);
    expect(get("[data-plan-save]").hasAttribute("disabled")).toBe(false);
  });

  it("distinguishes optional guide tags from a required seven-star restriction", async () => {
    const props = await fixture("a05_ch01_q01");
    const guide = props.guides[0];
    guide.championRequirement = {resolved:true,groups:[["t7"]],label:"7★ required"};
    const fight = startDraft(props.source,guide,[]).route.encounters[0];
    const tags = [{id:15,name:"Size M"},{id:18,name:"Metal"}];
    const terrax = {...champion,name:"Terrax"};
    const partial = {...champion,id:3,name:"One tag",tagRefs:tags.slice(0,1)};
    const match = {...champion,id:4,name:"Matched",tagRefs:tags};
    const rare = {...champion,id:5,name:"Six only",tagRefs:tags,obtainable:[6],owned:[{stars:6,rank:5}]};
    guide.advice = [{key:"example",title:"Example guide",videoUrl:null,encounters:{[fight.id]:{
      headline:null,tips:null,counterIds:[terrax.id,partial.id,rare.id,match.id],videos:[],
      restrictions:{requiredTags:tags,requiredTagMode:"ALL"},
    }}}];
    await render(<PlanScreen {...props} workspace={{...props.workspace,champions:[terrax,partial,rare,match]}}
      location={{fight:fight.id}}/>);
    expect(get("[data-focused-fight]").textContent).toContain("For this fight · #Size M + #Metal");
    const cards = [...document.querySelectorAll('[aria-label="Counter choices"] li[data-eligible] > button')];
    expect(cards.map(card => card.textContent)).toEqual([
      expect.stringContaining("MatchedOwned · 7★ R4"), expect.stringContaining("TerraxOwned · 7★ R4Outside guide"),
      expect.stringContaining("One tagOwned · 7★ R4Outside guide"), expect.stringContaining("Six onlyOwned · 6★ R5Unavailable"),
    ]);
    await tap('[aria-label="View Six only counter options"]');
    expect(get('[data-focused-fight]').textContent).toContain(guide.championRequirement!.label);
    expect(document.querySelector('[data-kind="counter"]')).toBeNull();
    await tap('[aria-label="Pick Terrax, 7 stars, owned rank 4, outside guide"]');
    await tap('[aria-label="View Terrax counter options"]');
    const select = '[aria-label="Terrax, 7 stars, owned rank 4, outside guide"]';
    expect(get(select).getAttribute("aria-disabled")).toBe("false");
    expect(get(select).getAttribute("aria-pressed")).toBe("true");
    expect(get('[aria-label="Counter options for Terrax"]').textContent).toContain("Outside guide");
    await tap('[aria-label="Cancel counter change"]');
    await tap('[aria-label="Remove counter"]');
    await openCatalog();
    await tap('dialog [aria-label="Pick Terrax, 7 stars, owned rank 4, outside guide"]');
    expect(get('[data-focused-fight]').textContent).toContain("Terrax 7★ is outside this guide");
    expect(get('[aria-label="View Terrax counter options"]').textContent).toContain("Picked");
    expect(get("[data-plan-save]").hasAttribute("disabled")).toBe(false);
  });

  it.each(["native","advisory"])("summarizes only visible owned rarities under a %s seven-star rule", async mode => {
    const props = await fixture("a05_ch01_q01");
    const guide = props.guides[0];
    if (mode === "native") guide.championRequirement = {resolved:true,groups:[["t7"]],label:"7★ required"};
    const first = startDraft(props.source,guide,[]).route.encounters[0];
    const fighter = {...champion,owned:[{stars:6,rank:4}]};
    guide.advice = [{key:"test",title:"Seven stars",videoUrl:null,restrictions:{minStarLevel:7},
      encounters:{[first.id]:{headline:null,tips:null,counterIds:[fighter.id],videos:[],restrictions:{}}}}];
    await render(<PlanScreen {...props} workspace={{...props.workspace,champions:[fighter]}}/>);
    await openCatalog();
    const filter = async (label:string) => {
      const button = [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find(b => b.textContent === label)!;
      await act(async () => button.click());
      return get("dialog li[data-eligible]");
    };
    const rosterSwitch = 'dialog [role="switch"][aria-label="My roster"]';
    await tap(rosterSwitch);
    const owned = get("dialog li[data-eligible]");
    expect(owned.textContent).toContain("Recommended");
    expect(owned.querySelector('[data-owned="false"]')).toBeNull();
    if (mode === "native") {
      expect(owned.getAttribute("data-eligible")).toBe("false");
      expect(owned.textContent).toContain(guide.championRequirement!.label);
    } else {
      expect(owned.getAttribute("data-eligible")).toBe("true");
      expect(owned.textContent).toContain("Outside guide");
      expect(get('dialog [aria-label="Pick Owned fighter, 6 stars, owned rank 4, outside guide"]')).toBeTruthy();
    }
    for (const label of ["Recommended","All"]) {
      const row = await filter(label);
      expect(row.textContent).toContain("Recommended");
      expect(row.getAttribute("data-eligible")).toBe(mode === "native" ? "false" : "true");
      expect(document.querySelector('dialog [data-owned="false"]')).toBeNull();
      await tap(rosterSwitch);
      if (mode === "native") {
        expect(get('dialog [aria-label="Pick Owned fighter, 7 stars, hypothetical"]')).toBeTruthy();
      } else {
        expect(get('dialog [aria-label="Pick Owned fighter, 6 stars, owned rank 4, outside guide"]')).toBeTruthy();
      }
      await tap(rosterSwitch);
    }
    expect(fighter.obtainable).toEqual([6,7]);
  });

  it("keeps owned copies outside the advice selectable under both Recommended and All", async () => {
    const props = await fixture("a05_ch01_q01");
    const guide = props.guides[0];
    const first = startDraft(props.source,guide,[]).route.encounters[0];
    const hero = {id:25,name:"Hero"};
    const fighter = {...champion,tagRefs:[hero],owned:[{stars:6,rank:4}]};
    guide.advice = [{key:"limit",title:"Test guide",videoUrl:null,restrictions:{minStarLevel:7,requiredTags:[hero]},
      encounters:{[first.id]:{headline:null,tips:null,counterIds:[fighter.id],videos:[],restrictions:{}}}}];
    await render(<PlanScreen {...props} workspace={{...props.workspace,champions:[fighter]}}/>);
    expect(get("[data-guide-selector]").textContent).toContain("For this guide · 7★ · #Hero");
    const preview = '[aria-label="Pick Owned fighter, 6 stars, owned rank 4, outside guide"]';
    expect(get(preview).textContent).toContain("Owned · 6★ R4Outside guide");
    await tap(preview);
    expect(get('[data-kind="counter"]').textContent).toContain("6★ R4");
    await tap('[aria-label="View Owned fighter counter options"]');
    const lower = '[aria-label^="Owned fighter, 6 stars, owned rank 4, outside guide"]';
    expect(get(lower).getAttribute("aria-disabled")).toBe("false");
    await tap('[aria-label="Owned fighter, 7 stars, hypothetical"]');
    expect(get('[data-kind="counter"]').textContent).toContain("7★ · Manual");
    await tap('[aria-label^="Change counter"]');
    const filter = [...document.querySelectorAll("dialog button")].find(button => button.textContent === "Recommended")!;
    await act(async () => (filter as HTMLButtonElement).click());
    await openCopies("Owned fighter");
    expect(get(lower).getAttribute("aria-disabled")).toBe("false");
    const all = [...document.querySelectorAll("dialog button")].find(button => button.textContent === "All")!;
    await act(async () => (all as HTMLButtonElement).click());
    await openCopies("Owned fighter");
    expect(get(lower).getAttribute("aria-disabled")).toBe("false");
    await tap(lower);
    expect(get('[data-kind="counter"]').textContent).toContain("6★ R4");
    expect(get("[data-focused-fight]").textContent).toContain("6★ is outside this guide");
  });

  it("warns before a guide replacement clears a same-copy pre-fight in Unlimited Swaps", async () => {
    const props = await fixture("a05_ch01_q01");
    const source = {...props.source,teamLimit:null};
    const guide = {...basePlanGuide(source),unlimitedSwaps:true};
    const draft = startDraft(source,guide,[]);
    const first = draft.route.encounters[0];
    guide.encounters[first.id] = {headline:null,tips:null,counterIds:[manual.id],videos:[],restrictions:{}};
    const prior = {championId:champion.id,stars:7};
    const run = record({...progressOf(draft),title:"Swaps",ref:source.ref,sourceVersion:source.version,
      scopeKey:"base",profileId:"profile",selections:{
        [first.id]:{counter:prior,prefight:prior,revivesUsed:0},
      }},"swaps");
    await render(<PlanScreen {...props} source={source} guides={[guide]} workspace={{...props.workspace,run,runs:[run]}}/>);
    await tap('[aria-label="View Manual fighter counter options"]');
    await tap('[aria-label="Manual fighter, 6 stars, hypothetical"]');
    expect(get('[data-focused-fight] [role="status"]').textContent).toContain("clears its pre-fight");
    expect(get('[aria-label^="Change pre-fight"]').textContent).toContain("Owned fighter");
    const confirm = [...document.querySelectorAll<HTMLButtonElement>('[data-focused-fight] button')]
      .find(button => button.textContent === "Replace counter")!;
    await act(async () => confirm.click());
    expect(get('[aria-label="Add pre-fight"]')).toBeTruthy();
  });

  it("carries a selected Explorer fight into Plan mode with no guide lookup or sign-in required", async () => {
    const props = await fixture("a05_ch01_q01");
    if (props.scene.kind !== "quest") throw new Error("Expected quest map");
    const {map} = props.scene;
    const node = map.encounters.at(-1)!.coordinate.join(",");
    const html = renderToString(<QuestMapExplorer map={map} initialNode={node}/>);
    const host = document.createElement("div");
    host.innerHTML = html;
    const link = host.querySelector("a[data-plan-entry]")!;
    expect(new URL(link.getAttribute("href")!,window.location.origin).searchParams.get("node")).toBe(node);
    const workspace = {...props.workspace, champions:[manual], profileId:null, signedIn:false};
    await render(<PlanScreen {...props} workspace={workspace} location={{node}}/>);
    expect(get("[data-plan-save]").textContent).toBe("Sign in to save");
    expect(document.querySelector('[aria-label^="Choose objective"]')).toBeNull();
    expect(document.body.textContent).not.toContain("Tips & counters");
    expect(get("[data-focused-fight]").getAttribute("data-focused-fight")).toBe(map.encounters.at(-1)!.id);
    await openCatalog();
    await tap('dialog [aria-label="Pick Manual fighter, 7 stars, hypothetical"]');
    expect(get("[data-focused-fight]").textContent).toContain("7★ · Manual");
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
  });

  it("takes the third Epilogue path on a midpoint tap under its returning portal", async () => {
    const props = await fixture("epilogue_ch01_q01");
    if (props.scene.kind !== "quest") throw new Error("Expected quest map");
    const {map} = props.scene;
    const original = JSON.stringify(map);
    const idOf = (gameId:string) => map.encounters.find(fight => fight.gameId === gameId)!.id;
    await render(<PlanScreen {...props} location={{path:"0"}}/>);
    expect(order()).toEqual([idOf("scarletwitch_current")]);

    const step = get('[data-plan-edge="15,16>15,17"]');
    const line = get('[data-from="15,16"][data-to="15,17"] [data-route-line]');
    const mid = (axis:string) => (Number(line.getAttribute(axis+"1"))+Number(line.getAttribute(axis+"2")))/2;
    const scale = .25;
    Object.defineProperty(step.parentElement,"getScreenCTM",{value:() => ({
      a:scale, b:0, c:0, d:scale, e:0, f:0,
    })});
    await act(async () => {step.dispatchEvent(new MouseEvent("click", {
      bubbles:true,detail:1,clientX:mid("x")*scale,clientY:mid("y")*scale,
    }));});
    expect(order()).toEqual([idOf("hulkbuster_movie")]);
    expect(new URL(location.href).searchParams.get("path")).toBe("2");
    const portal = '[data-route-edge][data-from="15,21"][data-to="15,9"]';
    expect(document.querySelectorAll(portal)).toHaveLength(1);
    expect(get(portal).getAttribute("data-route-portal")).toBe("true");
    expect(get(portal+" [data-route-line]").getAttribute("d")).toContain("Q");
    expect(document.querySelectorAll('[data-plan-edge="15,21>15,9"]')).toHaveLength(1);
    expect(JSON.stringify(map)).toBe(original);
  });

  it("keeps the two forks independent and restores inactive picks when a player taps back", async () => {
    await render(<PlanScreen {...necro} location={{path:"2"}}/>);
    const original = order();
    expect(original).toHaveLength(15);
    const selectedPaths = () => [...document.querySelectorAll('[data-plan-path][aria-pressed="true"]')]
      .map(path => path.getAttribute("aria-label"));
    const originalPaths = selectedPaths();
    expect(originalPaths.join(" ")).toContain("Path 3");
    expect(get("header").textContent).not.toMatch(/Selected route|Path 3/);
    expect(get('[aria-label="Map controls"]').textContent).toContain("15 fights");
    expect(original[0]).toBe(idOf("ex_titania"));
    await tap(marker("ex_titania"));
    await openCatalog();
    await tap('dialog [aria-label="Pick Owned fighter, 7 stars, owned rank 4"]');
    expect(get("[data-focused-fight]").textContent).toContain("7★ R4");
    await tap('[data-plan-edge="24,23>24,22"]');
    expect(selectedPaths()).not.toEqual(originalPaths);
    expect(order()[7]).not.toBe(original[7]);
    expect(order().slice(0,7)).toEqual(original.slice(0,7));
    await tap('[data-plan-edge="24,23>23,23"]');
    await tap(marker("ex_sauron"));
    expect(order()[0]).toBe(idOf("ex_sauron"));
    expect(order().slice(3)).toEqual(original.slice(3));
    expect(get('[aria-label="Team on this route"]').textContent).toContain("0 / 5");
    await tap(marker("ex_titania"));
    expect(order()).toEqual(original);
    expect(selectedPaths()).toEqual(originalPaths);
    expect(get("[data-focused-fight]").textContent).toContain("Owned fighter");
    expect(get('[aria-label="Team on this route"]').textContent).toContain("1 / 5");
  });

  it("previews all seven objectives with the actual route, optional suggestions and exact required team", async () => {
    const url = (gameId:string|null) => "/fixture/" + gameId + ".png";
    const source = {...necro.source,encounters:necro.source.encounters.map(f => ({...f,imageUrl:url(f.gameId)}))};
    const {members} = necro.guides.find(g => g.slug === "deathless")!.requiredTeam!;
    const fighters = members.map((member,i) => ({...champion,...member,id:10+i,imageUrl:url(member.gameId)}));
    const workspace = {...necro.workspace,champions:[
      {...champion,name:members[0].name,imageUrl:"/wrong-version.png"},...fighters.reverse(),
    ]};
    await render(<PlanScreen {...necro} workspace={workspace} source={source} location={{path:"2"}}/>);
    await tap(marker("ex_jubilee"));
    const chosen = order();
    expect(chosen[0]).toBe(idOf("ex_jubilee"));
    await tap('[aria-label^="Choose objective"]');
    const card = (slug:string) => get('dialog button[data-objective="' + slug + '"]');
    const images = (slug:string) => [...card(slug).querySelectorAll("img")].map(image => image.getAttribute("src"));
    expect(document.querySelectorAll("dialog button[data-objective]")).toHaveLength(7);
    expect(card("base").getAttribute("aria-pressed")).toBe("true");
    for (const [slug,first,last,count] of [
      ["base","ex_jubilee","grandmaster_blackorder",15],
      ["masterful-mutants","ex_sauron","ex_psychoman",7],
      ["worthy-gods","ex_titania","ex_psychoman",7],
      ["carinas-challengers","ex_jubilee","ex_sunspot",7],
      ["ten-year-challenge","ex_titania","grandmaster_blackorder",15],
      ["out-of-this-world","ex_odin","ex_sunspot",7],
    ] as const) {
      expect(card(slug).textContent).toContain(count + " fights on this route");
      expect(card(slug).textContent).toContain("Defenders");
      expect(images(slug)).toHaveLength(4);
      expect(images(slug)[0]).toBe(url(first));
      expect(images(slug).at(-1)).toBe(url(last));
    }
    expect(card("carinas-challengers").textContent).toContain("Right → Path 4 required");
    expect(card("ten-year-challenge").textContent).toContain("1 suggested");
    expect(card("ten-year-challenge").textContent).not.toContain("required");
    expect(card("deathless").textContent).toContain("Required team");
    expect(card("deathless").textContent).toContain("7★ each");
    expect(images("deathless")).toEqual(members.map(member => url(member.gameId)));
    expect(card("deathless").querySelector('[role="img"]')?.getAttribute("aria-label")).toContain(members[0].name);
    expect(card("deathless").textContent).not.toContain("Defenders");
    await tap('[data-objective="masterful-mutants"]');
    expect(order()[0]).toBe(idOf("ex_sauron"));
    await tap('[aria-label^="Choose objective"]');
    expect(images("base")[0]).toBe(url("ex_jubilee"));
    await tap('[data-objective="base"]');
    expect(order()).toEqual(chosen);
  });

  it("gives authored objective covers priority and labels only the fights in a preview", async () => {
    const option = necro.guides[0];
    const {route} = startDraft(necro.source,option,[]);
    const previewRoute = vi.fn(() => route);
    const planner = {previewRoute,champions:[]};
    await render(<ObjectivePreview option={{...option,imageUrl:"/fixture/art.jpg"}} planner={planner}/>);
    expect(get("img").getAttribute("src")).toBe("/fixture/art.jpg");
    expect(previewRoute).not.toHaveBeenCalled();
    const first = {...route.encounters[0],imageUrl:null};
    previewRoute.mockReturnValue({...route,encounters:[first]});
    await act(async () => root!.render(<ObjectivePreview option={option} planner={planner}/>));
    expect(get('[role="img"]').getAttribute("aria-label")).toBe(first.name);
    expect(document.body.textContent).toContain("1 fight on this route");
    expect(document.querySelector("img,svg")).toBeNull();
    previewRoute.mockReturnValue({...route,encounters:[]});
    await act(async () => root!.render(<ObjectivePreview option={option} planner={planner}/>));
    expect(document.body.textContent).toBe("No recorded fights on this route");
    expect(document.querySelector("img,svg")).toBeNull();
  });

  it("changes objective without overwriting the first draft and explains blocked paths and short finishes", async () => {
    await render(<PlanScreen {...necro} location={{path:"2"}}/>);
    const original = order();
    await tap('[aria-label="Add one revive"]');
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="carinas-challengers"]');
    expect(order()).toHaveLength(7);
    expect(order()[0]).toBe(idOf("ex_jubilee"));
    expect(order().at(-1)).toBe(idOf("ex_sunspot"));
    expect(get('header [data-tone="required"]').textContent).toBe("Path locked");
    expect(get("header").textContent).not.toContain("Path 4");
    expect(get('[aria-label="Map controls"]').textContent).toContain("7 fights");
    expect(get('[data-from="27,26"][data-to="28,27"]').getAttribute("data-plan-state")).toBe("required");
    expect(get('[data-from="27,26"][data-to="26,27"]').getAttribute("data-plan-state")).toBe("locked");
    expect(new URL(location.href).searchParams.get("objective")).toBe("preset:carinas-challengers");
    const locked = order();
    await tap(marker("ex_titania"));
    expect(order()).toEqual(locked);
    expect(get('[role="alert"]').textContent).toMatch(/objective/i);
    expect(document.querySelector('[aria-label="Route choices"], [data-plan-expand], [data-plan-options], [data-plan-branch], [data-plan-group]')).toBeNull();
    await tap('[data-plan-edge="27,26>26,27"]');
    expect(order()).toEqual(locked);
    expect(get('[role="alert"]').textContent).toContain("requires a different branch");
    expect(document.querySelector("dialog")).toBeNull();
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="base"]');
    expect(order()).toEqual(original);
    expect(get('[aria-label="Remove one revive"]').hasAttribute("disabled")).toBe(false);
  });

  it("shows a compact lock, team rule and endpoint instead of the path in a shared plan header", async () => {
    const {source,guides} = necro;
    const guide = guides.find(option => option.slug === "carinas-challengers")!;
    const draft = startDraft(source,guide,[]);
    const run = record({...progressOf(draft), title:"Short run", ref:source.ref, sourceVersion:source.version,
      scopeKey:guide.scopeKey, profileId:"test"},"shared");
    const workspace = {...necro.workspace, run, profileId:null, signedIn:false, readOnly:true, champions:[]};
    await render(<PlanScreen {...necro} guides={[guide]} scopeKey={guide.scopeKey} workspace={workspace} location={{share:"opaque"}}/>);
    const header = get("header").textContent;
    expect(header).toContain("Path locked");
    expect(header).toContain("Carina's Challengers");
    expect(header).toContain("Ends at " + draft.route.encounters.at(-1)!.name);
    expect(header).not.toMatch(/Selected route|Path 4/);
  });

  it("keeps optional path suggestions inside collapsed notes and usable after switching branches", async () => {
    await render(<PlanScreen {...necro} scopeKey="preset:ten-year-challenge"/>);
    const original = order();
    const suggestion = 'header [aria-label="Suggested routes"] button';
    const details = get('header [aria-label="Plan help"]');
    expect(details.hasAttribute("hidden")).toBe(true);
    expect(details.contains(get(suggestion))).toBe(true);
    expect(details.textContent).toContain("Tap a path");
    await tap('header button[aria-expanded]');
    expect(details.hasAttribute("hidden")).toBe(false);
    expect(details.textContent).not.toContain("Selected route");
    expect(get(suggestion).textContent).toContain("Titania → Guardian");
    expect(get(suggestion).hasAttribute("disabled")).toBe(true);
    await tap('[data-plan-edge="27,26>28,27"]');
    expect(order()[0]).not.toBe(original[0]);
    expect(get(suggestion).hasAttribute("disabled")).toBe(false);
    await tap(suggestion);
    expect(order()).toEqual(original);
    expect(document.querySelector("dialog,[data-plan-branch]")).toBeNull();
  });

  it("counts active seven-star challenge members, including synergies, and permits partial draft saves", async () => {
    const guide = necro.guides.find(g => g.scopeKey === "preset:deathless")!;
    const fighters = guide.requiredTeam!.members.map((entry,i) => ({
      ...champion, ...entry, id:10+i, tags:["Deathless"], tagRefs:[{id:14,name:"Deathless"}],
    }));
    const workspace = {...necro.workspace, champions:fighters};
    actions.saveExplorerRun.mockResolvedValue({ok:false,code:"conflict",error:"Run changed on another device."});
    await render(<PlanScreen {...necro} scopeKey={guide.scopeKey} workspace={workspace}/>);
    const team = () => get('[aria-label="Team on this route"]');
    expect(team().textContent).toContain("Required 7★ team · 0 / 5");
    await openCatalog();
    await tap('dialog [aria-label="Pick Guillotine (Deathless), 7 stars, owned rank 4"]');
    await tap('[aria-label="Team on this route"] h2 + button');
    await tap('[aria-label="King Groot (Deathless), 7 stars, owned rank 4"]');
    expect(team().textContent).toContain("Required 7★ team · 2 / 5");
    await tap(marker("ex_sauron"));
    expect(team().textContent).toContain("Required 7★ team · 1 / 5");
    await tap("[data-plan-save]");
    expect(actions.saveExplorerRun).toHaveBeenCalledWith(expect.objectContaining({
      synergyChampionIds:[11], synergyStars:{"11":7}, scopeKey:"preset:deathless",
    }));
    expect(get('[role="alert"]').textContent).toContain("Run changed on another device");
    await tap('[aria-label="Remove King Groot (Deathless) from synergies"]');
    expect(team().textContent).toContain("Required 7★ team · 0 / 5");
  });

  it("saves two independent runs for the same map and keeps assigned fights on the first", async () => {
    actions.saveExplorerRun.mockImplementation(async (input:SaveRunInput) => ({
      ok:true, run:record(input,"id-"+actions.saveExplorerRun.mock.calls.length),
    }));
    await render(<PlanScreen {...necro} location={{path:"2"}}/>);
    await openCatalog();
    await tap('dialog [aria-label="Pick Owned fighter, 7 stars, owned rank 4"]');
    await tap("[data-plan-save]");
    expect(new URL(location.href).searchParams.get("run")).toBe("id-1");
    await tap('[aria-label^="My runs"]');
    await tap('[aria-label="New run"]');
    expect(new URL(location.href).searchParams.has("run")).toBe(false);
    await tap(marker("ex_jubilee"));
    await tap("[data-plan-save]");
    const [one,two] = actions.saveExplorerRun.mock.calls.map(([args]) => args);
    expect(one.id).toBeUndefined();
    expect(two.id).toBeUndefined();
    expect(one.createKey).toMatch(/^[a-f0-9-]{36}$/i);
    expect(two.createKey).not.toBe(one.createKey);
    expect(one.title).not.toBe(two.title);
    expect(one.choices["27,26"]).not.toBe(two.choices["27,26"]);
    expect(one.selections[idOf("ex_titania")].counter.championId).toBe(1);
    expect(two.selections).toEqual({});
    await tap('[aria-label^="My runs"]');
    expect(get('dialog a[href$="run=id-1"]').textContent).toContain(one.title);
    expect(get('dialog a[href$="run=id-2"]').textContent).toContain(two.title);
  });

  it("lets a shared viewer inspect another branch while the owner's walk remains read only", async () => {
    const {source,guides} = necro;
    const draft = startDraft(source,guides[0],[],{path:"2"});
    const fight = draft.route.encounters[1];
    draft.selections[fight.id] = {counter:{championId:manual.id,stars:6},prefight:null,revivesUsed:0};
    draft.synergyChampionIds = [manual.id];
    draft.synergyStars = {[manual.id]:7};
    const run = record({...progressOf(draft), title:"Run shared", ref:source.ref, sourceVersion:source.version,
      scopeKey:"base", profileId:"test"},"shared");
    const workspace = {...necro.workspace, run, profileId:null, signedIn:false, readOnly:true, champions:[manual]};
    await render(<PlanScreen {...necro} guides={[guides[0]]} workspace={workspace} location={{share:"opaque"}}/>);
    expect(document.querySelector('header [aria-label^="My runs"],header [aria-label="Share this run"]')).toBeNull();
    expect(get('header a[href*="plan=1"]').getAttribute("href")).toBe(source.explorerHref + "?plan=1&objective=base");
    expect(get("header").textContent).toContain("Run shared");
    expect(document.querySelector('[aria-label="Run progress"]')).toBeNull();
    expect(get("header").textContent).not.toContain("Choose counter");
    expect(document.querySelector('header [aria-label="Dismiss planning tip"]')).toBeNull();
    const before = order();
    await tap(marker("ex_jubilee"));
    expect(order()).toEqual(before);
    await tap('[aria-label="View assignments for Manual fighter"]');
    expect(get("dialog").textContent).toContain("Synergy · 7★");
    expect(document.querySelector('[aria-label^="Remove "]')).toBeNull();
    await tap('dialog [aria-label^="Fight 2 · Counter · 6★"]');
    expect(document.activeElement).toBe(get(`[data-focused-fight="${fight.id}"] [data-kind="counter"]`));
    expect(order()).toEqual(before);
    expect(document.querySelector("[data-plan-save],[aria-label^='Browse my roster'],[aria-label='Browse all champions'],[aria-label^='Change counter'],[data-plan-edge]")).toBeNull();
    expect(document.body.textContent).toContain("Read only");
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
    expect(actions.setExplorerRunShared).not.toHaveBeenCalled();
  });

  it("keeps an imported continuation and the owner revision when duplicating a short objective into a fresh row", async () => {
    const guide = necro.guides.find(g => g.scopeKey === "preset:carinas-challengers")!;
    const data = startDraft(necro.source,guide,[]);
    const hidden = necro.source.encounters.find(f => f.boss && f.id !== guide.rules.endEncounterId)!;
    const run = record({
      ...progressOf(data), profileId:"profile", ref:necro.source.ref, title:"Imported",
      scopeKey:guide.scopeKey, sourceVersion:necro.source.version, inactiveChoices:{"30,23":"30,22"},
      synergyChampionIds:[2], selections:{[hidden.id]:{counter:{championId:1,stars:null},prefight:null,revivesUsed:3}},
    },"private-source");
    run.revision = 8;
    run.shareToken = "existing-private-token";
    actions.saveExplorerRun.mockImplementation(async (input:SaveRunInput) => ({ok:true,run:record(input,"fresh")}));
    await render(<PlanScreen {...necro} workspace={{...necro.workspace,run,runs:[run]}} scopeKey={guide.scopeKey}/>);
    expect(order()).not.toContain(hidden.id);
    await tap('[aria-label^="My runs"]');
    const duplicate = [...document.querySelectorAll("dialog button")].find(b => b.textContent === "Duplicate")!;
    await act(async () => { (duplicate as HTMLButtonElement).click(); });
    expect(document.querySelector('[aria-label="Share this run"]')).toBeNull();
    await tap("[data-plan-save]");
    const sent = actions.saveExplorerRun.mock.calls[0][0];
    expect(sent).toMatchObject({
      copyOf:{id:"private-source",revision:8}, selections:run.selections,
      inactiveChoices:run.inactiveChoices, synergyChampionIds:[2],
    });
    expect(sent).not.toHaveProperty("id");
    expect(sent.createKey).toMatch(/^[a-f0-9-]{36}$/i);
    expect(sent).not.toHaveProperty("shareToken");
    expect(new URL(location.href).searchParams.get("run")).toBe("fresh");
    expect(location.href).not.toContain("private-source");
    await tap('[aria-label="Add one revive"]');
    await tap("[data-plan-save]");
    expect(actions.saveExplorerRun.mock.calls[1][0]).toMatchObject({id:"fresh",revision:1});
    expect(actions.saveExplorerRun.mock.calls[1][0]).not.toHaveProperty("copyOf");
    expect(actions.saveExplorerRun.mock.calls[1][0]).not.toHaveProperty("createKey");
  });

  it("allows same-copy pre-fights only for explicit unlimited swaps and rejects reuse across active fights", async () => {
    const props = await fixture("a05_ch01_q01");
    const source = {...props.source,teamLimit:null};
    const guide = {...basePlanGuide(source),unlimitedSwaps:true};
    await render(<PlanScreen {...props} source={source} guides={[guide]}/>);
    await openCatalog();
    await tap('dialog [aria-label="Pick Owned fighter, 7 stars, owned rank 4"]');
    await tap('[aria-label="Add pre-fight"]');
    expect(get('dialog').textContent).toContain("must match the selected counter");
    await openCopies("Owned fighter","pre-fight");
    await tap('[aria-label="Owned fighter, 7 stars, owned rank 4"]');
    await tap('[aria-label="Next fight"]');
    await openCatalog();
    await tap('dialog [aria-label="Pick Owned fighter, 6 stars, hypothetical"]');
    expect(get('[data-kind="counter"]').textContent).toContain("6★ · Manual");
    await tap('[aria-label="Change rarity · Owned fighter"]');
    const used = get('[aria-label^="Owned fighter, 7 stars"]');
    expect(used.getAttribute("aria-disabled")).toBe("true");
    expect(used.getAttribute("aria-label")).toContain("already used");
    await tap('[aria-label="Cancel counter change"]');
    await tap('[aria-label="Previous fight"]');
    await tap('[aria-label="Remove counter"]');
    expect(get('[aria-label="Add pre-fight"]')).toBeTruthy();
  });

  it("does not grant unlimited swaps when a native team cap is unknown", async () => {
    const props = await fixture("a05_ch01_q01");
    const source = {...props.source,teamLimit:null,simultaneousTeamLimit:1,swapCoverage:"uncaptured" as const};
    await render(<PlanScreen {...props} source={source} guides={[basePlanGuide(source)]}/>);
    expect(get('[aria-label="Team on this route"]').textContent).toContain("1 at a time");
    await openCatalog();
    await tap('dialog [aria-label="Pick Owned fighter, 7 stars, owned rank 4"]');
    await tap('[aria-label="Add pre-fight"]');
    expect(get('dialog').textContent).toContain("Use different champions");
    expect(document.querySelector('dialog [aria-label^="Owned fighter, 7 stars"]')).toBeNull();
  });

  it("keeps both guest objectives editable when session storage rejects the handoff", async () => {
    const workspace = {...necro.workspace,profileId:null,signedIn:false,champions:[manual]};
    await render(<PlanScreen {...necro} workspace={workspace} location={{path:"2"}}/>);
    await tap('[aria-label="Add one revive"]');
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="carinas-challengers"]');
    await tap('[aria-label="Add one revive"]');
    await tap('[aria-label="Add one revive"]');
    const url = window.location.href;
    const write = vi.spyOn(Storage.prototype,"setItem").mockImplementation(() => { throw new Error("Quota exceeded"); });
    const save = '[aria-label="Run progress"] [data-plan-save]';
    expect(get(save).textContent).toBe("Sign in to save");
    await tap(save);
    expect(write).toHaveBeenCalledOnce();
    expect(window.location.href).toBe(url);
    expect(get('[role="alert"]').textContent).toContain("Your edits are still here");
    expect(get('[data-focused-fight]').textContent).toContain("Revives2");
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="base"]');
    expect(get('[data-focused-fight]').textContent).toContain("Revives1");
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
  });

  it("keeps a second objective draft and the masked sharing dialog when the first run's revision changes", async () => {
    const {source,guides} = necro;
    const initial = startDraft(source,guides[0],[],{path:"2"});
    let active = record({...progressOf(initial), title:"My version", ref:source.ref, sourceVersion:source.version,
      scopeKey:"base", profileId:"profile"},"owner");
    const view = () => <PlanScreen {...necro} workspace={{...necro.workspace,run:active,runs:[active]}}
      location={{run:active.id}}/>;
    actions.saveExplorerRun.mockImplementation(async (input:SaveRunInput) => {
      active = {...record(input,"owner"),revision:2};
      return {ok:true,run:active};
    });
    actions.setExplorerRunShared.mockImplementation(async ({shared}:{shared:boolean}) => {
      active = {...active,revision:active.revision+1,shareToken:shared ? "private-token" : null};
      return {ok:true,run:active};
    });
    await render(view());
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="carinas-challengers"]');
    await tap('[aria-label="Add one revive"]');
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="base"]');
    await tap('[aria-label="Add one revive"]');
    await tap("[data-plan-save]");
    await act(async () => root!.render(view()));
    await tap('[aria-label="Share this run"]');
    const usageNotice = "While this run is shared, its active counter picks can contribute to anonymous usage percentages.";
    expect(get("dialog").textContent).toContain(usageNotice);
    expect(actions.setExplorerRunShared).not.toHaveBeenCalled();
    await tap('dialog button:not([aria-label])');
    await act(async () => root!.render(view()));
    expect(actions.setExplorerRunShared).toHaveBeenLastCalledWith({id:"owner",revision:2,shared:true});
    expect(get("dialog").textContent).toContain(usageNotice);
    const link = new URL((get("dialog input.ph-no-capture") as HTMLInputElement).value);
    expect(link.searchParams.get("share")).toBe("private-token");
    expect(link.searchParams.get("run")).toBeNull();
    expect(document.body.textContent).not.toContain("private-token");
    const revoke = [...document.querySelectorAll("dialog button")].find(b => b.textContent === "Stop sharing")!;
    await act(async () => { (revoke as HTMLButtonElement).click(); });
    expect(actions.setExplorerRunShared).toHaveBeenLastCalledWith({id:"owner",revision:3,shared:false});
    expect(document.querySelector("dialog input")).toBeNull();
    await tap('[aria-label="Close dialog"]');
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="carinas-challengers"]');
    expect(get("[data-focused-fight]").textContent).toContain("Revives1");
    expect(order()).toHaveLength(7);
  });

  it("reuses a lost first-save key across objective switches, but gives an intentional duplicate a fresh key", async () => {
    actions.saveExplorerRun.mockRejectedValueOnce(new Error("Lost response"))
      .mockImplementation(async (input:SaveRunInput) => ({ok:true,run:record(input,"existing")}));
    await render(<PlanScreen {...necro} location={{path:"2"}}/>);
    await tap('[aria-label="Add one revive"]');
    await tap("[data-plan-save]");
    const sent = actions.saveExplorerRun.mock.calls[0][0];
    expect(sent.createKey).toMatch(/^[a-f0-9-]{36}$/i);
    expect(document.body.innerHTML).not.toContain(sent.createKey);
    expect(location.href).not.toContain(sent.createKey);
    expect(get('[role="alert"] a').getAttribute("href")).toBe("/planning/quests");
    expect(get("[data-plan-save]").textContent).toBe("Retry save");
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="carinas-challengers"]');
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="base"]');
    await tap("[data-plan-save]");
    expect(actions.saveExplorerRun.mock.calls[1][0]).toEqual(sent);
    expect(new URL(location.href).searchParams.get("run")).toBe("existing");
    await tap('[aria-label^="My runs"]');
    const duplicate = [...document.querySelectorAll("dialog button")].find(b => b.textContent === "Duplicate")!;
    await act(async () => { (duplicate as HTMLButtonElement).click(); });
    await tap("[data-plan-save]");
    const last = actions.saveExplorerRun.mock.calls[2][0];
    expect(last.createKey).toMatch(/^[a-f0-9-]{36}$/i);
    expect(last.createKey).not.toBe(sent.createKey);
    expect(last.copyOf).toEqual({id:"existing",revision:1});
  });

  it("revokes a shared link before saving a private rename and picks, then uses the advanced revision", async () => {
    const props = await fixture("a05_ch01_q01");
    const initial = startDraft(props.source,props.guides[0],[]);
    const saved = record({...progressOf(initial), title:"Previously shared", ref:props.source.ref,
      sourceVersion:props.source.version, scopeKey:"base", profileId:"profile"},"mine");
    saved.shareToken = "prior-token";
    saved.revision = 8;
    actions.setExplorerRunShared.mockResolvedValue({ok:true,run:{...saved,shareToken:null,revision:9}});
    actions.saveExplorerRun.mockImplementation(async (input:SaveRunInput) => ({
      ok:true,run:{...record(input,"mine"),revision:10},
    }));
    await render(<PlanScreen {...props} workspace={{...props.workspace,run:saved,runs:[saved]}} location={{run:saved.id}}/>);
    await openCatalog();
    await tap('dialog [aria-label="Pick Owned fighter, 7 stars, owned rank 4"]');
    await tap('[aria-label^="My runs"]');
    const input = get("dialog input");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,"Private changes");
      input.dispatchEvent(new Event("input",{bubbles:true}));
    });
    await tap('dialog button:not([aria-label])');
    expect(document.body.textContent).toContain("Saving updates the existing link");
    await tap('[aria-label="Share this run"]');
    expect(get("dialog").textContent).toContain("last save");
    const revoke = [...document.querySelectorAll("dialog button")].find(b => b.textContent === "Stop sharing")!;
    await act(async () => { (revoke as HTMLButtonElement).click(); });
    expect(actions.setExplorerRunShared).toHaveBeenCalledWith({id:"mine",revision:8,shared:false});
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
    expect(get("dialog button:not([aria-label])").hasAttribute("disabled")).toBe(true);
    await tap('[aria-label="Close dialog"]');
    expect(get('[aria-label^="My runs"]').textContent).toContain("Private changes");
    expect(get('[aria-label="Share this run"]').hasAttribute("disabled")).toBe(true);
    expect(get("[data-focused-fight]").textContent).toContain("Owned fighter");
    await tap("[data-plan-save]");
    expect(actions.saveExplorerRun).toHaveBeenCalledWith(expect.objectContaining({
      id:"mine",revision:9,title:"Private changes",selections:expect.objectContaining({
        [initial.focus!]:expect.objectContaining({counter:{championId:1,stars:7}}),
      }),
    }));
  });
});
